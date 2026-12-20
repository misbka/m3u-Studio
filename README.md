# M3U Studio

Editor de playlists M3U/M3U8 para IPTV, feito em Electron. Interface escura e moderna, com lista virtualizada para aguentar playlists grandes sem travar o sistema.

## Recursos

- Abrir vários arquivos `.m3u`/`.m3u8` (substituir ou mesclar), por botão, atalho `Ctrl+O` ou arrastando arquivos para a janela.
- Editar canais: nome, grupo, URL, `tvg-id`, `tvg-name`, `tvg-logo`, duração, atributos extras e linhas extras.
- Gerenciar grupos: criar, renomear, excluir, reordenar por arrastar e mover canais entre grupos.
- Busca em todos os grupos, seleção múltipla (`Ctrl`/`Shift`), renomear em massa com prévia e numeração.
- Verificação de streams com status por canal (OK, timeout, erro, etc.).
- Ordenar por nome ou por status.
- Editar o cabeçalho `#EXTM3U` (ex.: `url-tvg`).
- Salvar `.m3u`, importar/exportar projeto em JSON, backup automático antes de limpar.
- Salvamento automático do estado do app.
- **Idiomas:** Português (Brasil), English e Español, nas Configurações.
- **VLC:** configure o caminho do `vlc.exe` nas Configurações e clique duas vezes em um canal para abri-lo no VLC.
- **Logo:** botão ao lado do campo `tvg-logo` que pesquisa `"<nome do canal> logo png"` no Google Imagens pelo navegador.

## Requisitos

- Windows 10/11 (x64)
- [Node.js](https://nodejs.org/) 18 ou mais recente
- VLC (opcional, para abrir canais com duplo clique)

## Como rodar

```bash
npm install
npm start
```

## Gerar o instalador

```bash
npm run dist
```

Os arquivos são gerados em `dist/`:

- `M3U-Studio-Setup-1.0.0.exe` — instalador (NSIS)
- `M3U-Studio-Portable-1.0.0.exe` — versão portátil

## Estrutura

```
main.js          processo principal (janelas, arquivos, VLC, verificação de streams)
preload.js       ponte segura entre o renderer e o main
src/index.html   interface
src/styles.css   tema e layout
src/parser.js    leitura e escrita de M3U/M3U8
src/i18n.js      traduções (pt-BR, en, es)
src/app.js       lógica da interface
build/icon.png   ícone do app
```

## Atalhos

| Atalho | Ação |
| --- | --- |
| `Ctrl+O` | Abrir playlist |
| `Ctrl+S` | Salvar M3U |
| `Ctrl+F` | Buscar canais |
| Duplo clique no canal | Abrir no VLC |

## Licença

MIT
