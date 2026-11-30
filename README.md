# ROD: Race of Dystopia

Corrida arcade 3D para navegador, inspirada em **POD: Planet of Death** (1997) e na série **MegaRace**, especialmente MegaRace 2 na jogabilidade. Um planeta minerador foi
devastado por um vírus liberado nas minas. Só restou uma nave de resgate com **um único assento livre**, e os
sobreviventes montam carros com sucata para disputar um campeonato mortal nas pistas abandonadas. Quem vencer
garante a vaga para escapar.

**Jogar:** https://fredfontes.github.io/ROD/

## Recursos

- **Campeonato pela vaga de resgate** com 4 pistas: Poço 7, Refinaria Tóxica, Fundição Rubra e Plataforma Ômega. Há pontuação por posição, sucata como prêmio e um final com a nave.
- **6 carros na pista**: você e 5 rivais com IA, cada um com habilidade e agressividade próprias.
- **Pistas com caminhos alternativos**, túneis, rampas com salto, barreiras e muros.
- **Armadilhas**: prensas hidráulicas, poças tóxicas e barris que explodem em grupo.
- **Sistema de danos**: as batidas reduzem a velocidade, a aceleração e a direção. Quando a integridade chega a zero, o carro é destruído e reaparece com penalidade. Pickups de reparo, nitro e sucata ficam espalhados pela pista.
- **Garagem** com 4 chassis (Sucateiro, Rato de Mina, Mamute e Agulha), 4 upgrades (Motor, Blindagem, Pneus e Nitro) e escolha de cor.
- **Corrida livre**, 3 câmeras, minimapa, HUD completo, presets de qualidade, aceleração automática no toque e save local.
- **Responsivo**: teclado, gamepad e controles de toque no celular.

## Controles

| Ação | Teclado | Gamepad | Toque |
|---|---|---|---|
| Acelerar | W ou ↑ | RT ou A | ACEL (ou automático) |
| Frear / Ré | S ou ↓ | LT ou B | FREIO |
| Virar | A / D ou ← / → | Analógico esquerdo ou direcional | ◄ ► |
| Nitro | Shift ou N | Y ou RB | NITRO |
| Freio de mão | Espaço | X | — |
| Câmera | C | LB | — |
| Reaparecer na pista | R | Select | — |
| Pausa | Esc ou P | Start | botão ❚❚ |

## Usando seus próprios carros .glb

Os carros já vêm com **modelos poligonais procedurais** (fallback) feitos em Three.js. Você pode trocá-los de duas formas.

**1. Pela garagem (sem código):** em *Garagem*, envie um `.glb` para o chassi selecionado. O modelo fica salvo
no IndexedDB do navegador e continua lá depois de recarregar a página. *Remover* volta para o fallback.

**2. No repositório (vale para todos os jogadores):** coloque os arquivos em `public/assets/cars/` e edite
`public/assets/cars/cars.json`:

```json
{
  "sucateiro": { "url": "assets/cars/sucateiro.glb" },
  "rato":      { "url": "assets/cars/rato.glb", "rotationY": 3.14159 },
  "mamute":    { "url": "assets/cars/mamute.glb", "length": 5.2, "yOffset": 0.05 },
  "agulha":    { "url": "assets/cars/agulha.glb" }
}
```

O ajuste é automático. O modelo é centralizado e as rodas ficam no chão (y = 0). O eixo horizontal mais longo
é alinhado com a frente (+Z) e escalado para o comprimento do chassi. Os campos opcionais são estes:

- `rotationY`: rotação em radianos, para quando o carro aparece de ré ou de lado;
- `length`: comprimento em metros;
- `yOffset`: ajuste de altura.

Use GLB com texturas embutidas e, de preferência, menos de 50 mil triângulos. Os rivais com o mesmo chassi
também usam o modelo.

## Arquitetura

```
src/
  engine/   input (teclado/gamepad/toque), audio (WebAudio), save (localStorage validado),
            carStore (IndexedDB dos GLBs), renderer (presets de qualidade), loop (passo fixo)
  game/     data (carros, rivais, pistas, upgrades), rules (regras puras: stats, dano, ranking, campeonato),
            track (geometria lógica da pista), car (física arcade e colisões), hazards (prensas, poças,
            barris, pickups), ai (pilotos rivais), sim (RaceSim headless e testável),
            library (pré-carga de texturas/GLBs), carView (carro procedural + normalização de GLB),
            world (cena 3D da pista), fx (partículas), race (une simulação, cena, câmera e áudio),
            showroom (plataforma da garagem)
  ui/       hud (HUD e minimapa), touch (controles de toque)
  app.ts    telas e fluxo (história, título, campeonato, garagem, corrida, resultados, final)
```

A simulação (`sim.ts`) não depende do Three.js e roda em Node. Os testes em `tests/` usam isso para disputar
corridas completas e garantir que todas as pistas possam ser concluídas.

**Stack:** Three.js 0.186, TypeScript, Vite, Vitest e Playwright (smoke E2E).

## Desenvolvimento

```bash
pnpm install
pnpm dev                       # http://localhost:3000
pnpm test                      # testes de regras e simulação
pnpm run manus:build-source    # build de produção em dist/
pnpm smoke                     # smoke E2E com Playwright (capturas em shots/)
```

## Deploy (GitHub Pages)

O workflow `.github/workflows/deploy.yml` faz o build e publica `dist/` no GitHub Pages a cada push na `main`.
O Vite usa `base: './'`, e todos os assets (texturas, modelos, áudio e fontes) ficam no próprio repositório,
em `public/assets`, com caminhos relativos. Assim o jogo roda em `https://fredfontes.github.io/ROD/` sem
depender de CDN externo.

## Créditos

Veja [CREDITS.md](CREDITS.md). As texturas são do ambientCG e os modelos de cenário do Poly Haven, todos CC0.
Os modelos de cenário principais, o áudio e a arte de capa foram gerados para o projeto. POD: Planet of Death,
a série MegaRace (especialmente MegaRace 2 na jogabilidade) e o [tufg](https://github.com/fredfontes/tufg) serviram só de inspiração.
