<#
.SYNOPSIS
    Vigia do backup do Sistema de RNC — alarme de rotina parada e cópia opcional
    para pasta de rede (T10.1).

.DESCRIPTION
    Roda como Tarefa Agendada do Windows, 30 minutos depois do horário do dump.
    Faz duas coisas, nesta ordem:

    1. ALARME. Confere a idade do dump mais novo. Passando do limite, sai com
       código DIFERENTE DE ZERO. Esse código aparece como "Resultado da última
       execução" no Agendador de Tarefas — e é o único sinal visível de que o
       backup parou, num servidor sem monitoramento. Um backup que falha em
       silêncio só é descoberto no dia da restauração.

    2. CÓPIA PARA A REDE — implementada e DESLIGADA por padrão (decisão D1).
       O parâmetro -Destino vem vazio. Preenchido com um caminho UNC, copia os
       dumps para lá e aplica retenção própria no destino. Ligar é preencher um
       parâmetro na Tarefa Agendada; nenhuma linha deste arquivo muda.

    Por que o vigia roda FORA do Docker: o contêiner nunca vê a credencial de um
    compartilhamento SMB — quem autentica é a conta da Tarefa Agendada, então
    não há usuário nem senha de rede escritos em arquivo nenhum. E um volume
    CIFS montado pelo Compose faria a queda do share impedir o contêiner de
    subir; deste jeito, o dump local sai do mesmo jeito.

.NOTES
    Windows PowerShell 5.1 (powershell.exe) — é o que existe no servidor.
    Sem operador ternário, sem `??`, sem `&&`, sem `-AsHashtable`: nada disso
    existe na 5.1 e cada um vira erro de parser, que na Tarefa Agendada aparece
    só como um código de saída estranho.

    Este arquivo é UTF-8 COM BOM de propósito. Sem o BOM, a 5.1 lê o script como
    ANSI e os acentos das mensagens saem corrompidos. Ao editar, mantenha o BOM.

.PARAMETER Pasta
    Pasta local dos dumps, no servidor. A mesma de BACKUP_DIR_HOST no .env.

.PARAMETER IdadeMaximaHoras
    Idade tolerada do dump mais novo. 36h (e não 24h) porque a rotina tem
    catch-up: um servidor desligado à 01:00 e religado às 08:30 gera o dump mais
    tarde no mesmo dia, e um limite de 24h daria alarme falso.

.PARAMETER Destino
    Caminho UNC da pasta de rede (ex.: \\servidor\backups\rnc). Vazio = cópia
    desligada (padrão).

.PARAMETER RetencaoDias
    Retenção aplicada NO DESTINO de rede. A retenção local é do contêiner.

.EXAMPLE
    .\vigia-backup.ps1 -Pasta C:\rnc\backups

.EXAMPLE
    .\vigia-backup.ps1 -Pasta C:\rnc\backups -Destino \\arquivos\backups\rnc
#>
[CmdletBinding()]
param(
    [string] $Pasta = 'C:\rnc\backups',
    [int]    $IdadeMaximaHoras = 36,
    [string] $Destino = '',
    [int]    $RetencaoDias = 30
)

# Códigos de saída — é o que o Agendador de Tarefas mostra. Numerados para que
# a coluna "Resultado da última execução" diga QUAL problema, não só "deu erro".
#   0 - tudo certo
#   2 - a pasta local não existe
#   3 - não há dump nenhum na pasta
#   4 - o dump mais novo passou da idade máxima (A ROTINA PAROU)
#   5 - a cópia para a rede falhou
$SAIDA_OK              = 0
$SAIDA_PASTA_AUSENTE   = 2
$SAIDA_SEM_DUMP        = 3
$SAIDA_DUMP_VELHO      = 4
$SAIDA_COPIA_FALHOU    = 5

function Escrever {
    param([string] $Mensagem)
    $carimbo = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Output "[vigia $carimbo] $Mensagem"
}

# ── 1. A pasta local existe ──────────────────────────────────────────────────
if (-not (Test-Path -LiteralPath $Pasta)) {
    Escrever "ERRO: a pasta '$Pasta' nao existe. Confira BACKUP_DIR_HOST no .env e se a pasta foi criada no servidor."
    exit $SAIDA_PASTA_AUSENTE
}

# ── 2. Qual é o dump mais novo ───────────────────────────────────────────────
# Só arquivos publicados: o padrão 'rnc-*.dump' deixa de fora os '.parcial', que
# são dumps interrompidos. Contar um parcial como backup do dia seria mentir.
$dumps = @(Get-ChildItem -LiteralPath $Pasta -Filter 'rnc-*.dump' -File -ErrorAction SilentlyContinue)

if ($dumps.Count -eq 0) {
    Escrever "ERRO: nenhum dump encontrado em '$Pasta'. A rotina de backup nunca rodou ou esta gravando em outro lugar."
    exit $SAIDA_SEM_DUMP
}

$maisNovo = $dumps | Sort-Object -Property LastWriteTime -Descending | Select-Object -First 1
$idade = (New-TimeSpan -Start $maisNovo.LastWriteTime -End (Get-Date)).TotalHours
$idadeTexto = [math]::Round($idade, 1)
$tamanhoMb = [math]::Round($maisNovo.Length / 1MB, 2)

Escrever "dump mais novo: $($maisNovo.Name) - $tamanhoMb MB - $idadeTexto h atras ($($dumps.Count) arquivo(s) na pasta)"

# O alarme é avaliado agora, mas a saída acontece no FIM: mesmo com o dump
# velho, copiar o que existe para a rede ainda vale a pena.
$alarme = $false
if ($idade -gt $IdadeMaximaHoras) {
    Escrever "ALARME: o dump mais novo tem $idadeTexto h, acima do limite de $IdadeMaximaHoras h. A ROTINA DE BACKUP PAROU."
    Escrever "Verifique com: docker compose -f docker/compose.yml logs --tail 50 backup"
    $alarme = $true
}

# ── 3. Cópia para a rede (desligada por padrão — D1) ─────────────────────────
if ([string]::IsNullOrWhiteSpace($Destino)) {
    Escrever "copia para a rede: DESLIGADA (parametro -Destino vazio). O backup existe apenas neste servidor."
}
else {
    Escrever "copiando para '$Destino'..."

    if (-not (Test-Path -LiteralPath $Destino)) {
        # NÃO cria o destino: um UNC inacessível por queda de rede ou por falta
        # de permissão faria o New-Item criar uma PASTA LOCAL com nome parecido,
        # e o backup "copiado" ficaria no mesmo disco que ele deveria deixar.
        Escrever "ERRO: o destino '$Destino' nao esta acessivel. Se a tarefa roda como SYSTEM, essa conta acessa a rede com a identidade da MAQUINA e normalmente nao tem permissao no compartilhamento."
        exit $SAIDA_COPIA_FALHOU
    }

    # /MIR NAO e usado, de proposito: ele espelharia o destino na origem e
    # APAGARIA na rede exatamente os dumps que a retencao local ja removeu do
    # servidor — matando a razao de existir da copia remota (guardar mais).
    # /XO copia so o que e mais novo; /R:2 /W:5 evita a tarefa ficar horas
    # tentando quando a rede caiu.
    $argumentos = @(
        $Pasta,
        $Destino,
        'rnc-*.dump',
        '/COPY:DAT',
        '/XO',
        '/R:2',
        '/W:5',
        '/NJH',
        '/NJS',
        '/NP',
        '/NDL'
    )
    & robocopy.exe @argumentos | Out-Null
    $codigoRobocopy = $LASTEXITCODE

    # Robocopy usa codigos de bit: 0-7 sao sucesso (0 = nada a copiar,
    # 1 = copiou), 8 ou mais sao falha. Tratar "diferente de zero" como erro
    # faria toda execucao bem-sucedida parecer falha.
    if ($codigoRobocopy -ge 8) {
        Escrever "ERRO: robocopy terminou com codigo $codigoRobocopy (falha)."
        exit $SAIDA_COPIA_FALHOU
    }

    Escrever "copia concluida (robocopy $codigoRobocopy)."

    # Retencao no destino de rede — propria, porque o destino guarda o que a
    # origem ja apagou.
    if ($RetencaoDias -gt 0) {
        $limite = (Get-Date).AddDays(-$RetencaoDias)
        $antigos = @(
            Get-ChildItem -LiteralPath $Destino -Filter 'rnc-*.dump' -File -ErrorAction SilentlyContinue |
                Where-Object { $_.LastWriteTime -lt $limite }
        )

        foreach ($arquivo in $antigos) {
            try {
                Remove-Item -LiteralPath $arquivo.FullName -Force -Confirm:$false -ErrorAction Stop
            }
            catch {
                Escrever "AVISO: nao foi possivel remover '$($arquivo.Name)' do destino: $($_.Exception.Message)"
            }
        }

        Escrever "retencao remota de $RetencaoDias dias aplicada - $($antigos.Count) arquivo(s) avaliado(s) para remocao."
    }
}

# ── 4. Saída ─────────────────────────────────────────────────────────────────
if ($alarme) {
    exit $SAIDA_DUMP_VELHO
}

Escrever "OK."
exit $SAIDA_OK
