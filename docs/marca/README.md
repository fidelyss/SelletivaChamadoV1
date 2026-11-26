# Identidade visual — coloque aqui os arquivos da marca

Esta pasta recebe o material para deixar o sistema com a cara da Selletiva:

| Arquivo | O que é | De quem |
|---|---|---|
| `logo.svg` (ou `.png` em alta) | Logo principal, versão para fundo claro | Rafael |
| `logo-branco.svg` | Logo para fundo escuro (cabeçalho azul) | Rafael |
| `favicon.svg` / `favicon.png` | Símbolo para a aba do navegador | Rafael |
| `smart-*.png` | Prints das telas do Selletiva Smart (referência de cores e estilo) | TI |
| `manual-marca.pdf` | Manual de marca, se existir | Marketing |

Depois de copiar os arquivos, peça ao Claude Code: **"leia os arquivos de docs\marca e aplique a identidade visual"**.
As cores ficam centralizadas em `apps/web/src/styles/theme.css` (portal) e no topo de
`apps/api/src/modules/email/templates.ts` (e-mails) — trocar a paleta é editar esses dois pontos.
