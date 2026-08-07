# Guia do RGQ — Gestão da Qualidade

**Para quem:** Responsável pela Gestão da Qualidade
**Endereço do sistema:** `http://<ip-do-servidor>:8091`

Você é o único perfil que enxerga **tudo** e o único que encerra documento. Este
guia é o resumo do que só você faz.

---

## No fluxo do RNC

| Etapa | O que você faz |
|---|---|
| **Designar** | RNC aberta → escolher o responsável pela tratativa (o setor é ajustável). Entra no sino dele |
| **Redesignar** | Trocar o responsável durante a tratativa. Sai do sino de um, entra no do outro, e fica registrado |
| **Verificar eficácia** | Data da reinspeção · **solução adequada Sim/Não** · observações · assinar |
| **Encerrar** | *Sim* → `ENCERRADA_EFICAZ`. *Não* → `ENCERRADA_INEFICAZ`, e o **nº do RAC passa a ser obrigatório** — o sistema oferece abrir o RAC já vinculado |
| **Cancelar** | Justificativa obrigatória. **Não funciona em RNC já encerrada** |
| **Corrigir depois de assinada** | Só você, com justificativa. O antes/depois fica no histórico e o campo aparece marcado na tela |

---

## No fluxo do RAC

| Etapa | O que você faz |
|---|---|
| **Abrir RAC** | Direto, ou a partir de um RNC encerrado ineficaz (nasce vinculado e pré-preenchido) |
| **Designar o responsável pelo processo** | Na abertura |
| **Verificar (campo 10)** | Implementada Sim/Não · Eficaz Sim/Não · observações · assinar |
| **Encerrar** | *Eficaz Sim* → `ENCERRADO_EFICAZ`. *Não* → `ENCERRADO_INEFICAZ` + **Nova Ação**: um RAC novo, encadeado a este, com o número em destaque |
| **Cancelar** | Justificativa obrigatória. Não funciona em RAC encerrado |

---

## ⚠️ Duas coisas que o RAC **não** faz (e o RNC faz)

São limitações conhecidas e aceitas. Elas mudam o seu jeito de trabalhar, não são
bugs a reportar.

### 1. Responsável de RAC não se troca

**Não existe "trocar responsável pelo processo" no RAC** — o equivalente à
redesignação do RNC não foi implementado.

Se a pessoa sai de férias, se afasta ou é desligada com um RAC em aberto, a única
saída é **cancelar o RAC com justificativa e abrir outro** com o responsável
correto. Isso **queima um número da série** e deixa um cancelamento no histórico.

**Na prática:** antes de designar, confirme que a pessoa vai estar disponível
até o fim. E peça à equipe que avise você **antes** de sair de férias com RAC
aberto.

### 2. No RAC, assinatura não volta

**Não existe correção pós-assinatura no RAC.** Nem para você.

Erro de digitação em RAC assinado é permanente. A saída é a mesma: cancelar e
abrir outro. Por isso o guia do responsável pelo processo diz, em letras
grandes: *confira antes de assinar*.

**No RNC a correção existe** e é sua — não confunda os dois.

---

## Cadastros

### Setores

**Listar · criar · renomear · inativar.** Setor **não se apaga** — o histórico
dos documentos depende dele.

Ao inativar um setor com usuários ativos ou RNC em aberto, o sistema **avisa com
a contagem e pede confirmação**. Ele avisa, não bloqueia: a decisão é sua. O
setor inativo sai das seleções e **permanece** nos documentos antigos.

### Usuários

**Listar · criar · editar · inativar · resetar senha.**

| Perfil | Enxerga |
|---|---|
| **Comum** | Só o que é dele — emitiu, é responsável da tratativa, do processo ou de uma ação |
| **Líder de setor** | O acima, mais tudo do setor dele |
| **RGQ** | Tudo |

- Usuário **não se apaga**, se inativa
- **Reset de senha** gera uma temporária, mostrada **uma vez só** — anote antes
  de fechar. A pessoa é obrigada a trocá-la no primeiro acesso
- O sistema **bloqueia** inativar ou rebaixar o **último RGQ ativo**

---

## 🔑 Crie um segundo RGQ

Enquanto houver **um único RGQ**, perder essa senha trava a administração
inteira: não há recuperação por e-mail, e quem reseta senha dos outros é você.

Leva dois minutos na tela de usuários. Pode ser uma conta de reserva, com a senha
guardada em envelope. **Vale fazer no dia do go-live.**

> Se acontecer antes de existir o segundo RGQ, há um procedimento de recuperação
> em `docs/runbook-implantacao.md`, Parte 9 — mas ele exige acesso ao servidor.

---

## Rotina

| Quando | O quê |
|---|---|
| Diário | O **sino de pendências** — designações e verificações esperando você |
| Diário | A coluna **"Parado há"** na lista: o topo é o que está parado há mais tempo |
| Semanal | O **Resultado da última execução** do vigia de backup, no Agendador de Tarefas do servidor |
| Semestral | **Ensaio de restauração** do backup (`docs/operacao-backup.md`, Parte 4) |

---

## O que ninguém consegue fazer, nem você

| Não existe | Por quê |
|---|---|
| Apagar RNC ou RAC | O máximo é **cancelar** com justificativa (requisito de escopo) |
| Editar ou apagar o log de auditoria | O banco tem gatilhos que **recusam** alteração e exclusão. É a garantia que o auditor verifica sem ler código |
| Autocadastro | Todo usuário é criado por você |
| Recuperar senha por e-mail | Reset é sempre pela sua mão |

---

## Documentos de apoio

| Preciso... | Documento |
|---|---|
| Subir ou reconfigurar o sistema | `docs/runbook-implantacao.md` |
| Backup, restauração, alarme | `docs/operacao-backup.md` |
| Validar o sistema ponta a ponta | `docs/roteiro-homologacao.md` |
| Conferência dos PDF aprovados | `docs/conferencia-for-004.md` · `docs/conferencia-for-005.md` |
| Treinar alguém | `docs/treinamento/` — um guia por papel |
