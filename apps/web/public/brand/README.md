# Marca da Selletiva

Coloque aqui os arquivos oficiais da marca (pedir ao Rafael):

| Arquivo            | Uso                                                        |
|--------------------|------------------------------------------------------------|
| `logo.svg`         | Logo para fundo claro (cabeçalho, tela de login)           |
| `logo-dark.svg`    | Logo para fundo escuro (barra lateral azul, modo escuro)   |
| `favicon.svg`      | Ícone da aba do navegador (substitui `public/favicon.svg`) |

- Prefira **SVG**. Se só houver PNG, use `logo.png`/`logo-dark.png` com pelo menos 400 px de largura
  e ajuste a extensão em `src/components/BrandLogo.tsx`.
- Enquanto os arquivos não existirem, o app mostra o wordmark em texto "Selletiva Chamados".

## Cores

Todas as cores do sistema ficam em **um único arquivo**: `src/styles/theme.css`.
Troque os valores de `--brand-*` pela paleta oficial e o app inteiro (e os gráficos) acompanha.
Lembre de atualizar também as duas cores dos e-mails em `apps/api/src/modules/email/templates.ts` (`BRAND`).
