# ROD: Race of Dystopia — Créditos e proveniência de assets

## Texturas (CC0 1.0 — ambientCG, https://ambientcg.com)
Baixadas via `https://ambientcg.com/get?file=<ID>_1K-JPG.zip`, reduzidas para 512 px (cor, normal GL, rugosidade).
- Asphalt025C → `public/assets/textures/asphalt_*` — https://ambientcg.com/view?id=Asphalt025C
- Metal049A → `metal_*` — https://ambientcg.com/view?id=Metal049A
- Concrete034 → `concrete_*` — https://ambientcg.com/view?id=Concrete034
- Ground054 → `ground_*` — https://ambientcg.com/view?id=Ground054
- DiamondPlate008C → `plate_*` — https://ambientcg.com/view?id=DiamondPlate008C
- Rust004 → `rust_*` — https://ambientcg.com/view?id=Rust004

## Modelos 3D (CC0 1.0 — Poly Haven, https://polyhaven.com)
glTF 1k via API `https://api.polyhaven.com/files/<id>`, convertidos para GLB e texturas a 512 px com gltf-transform.
- street_lamp_01 — https://polyhaven.com/a/street_lamp_01
- Barrel_01 — https://polyhaven.com/a/Barrel_01
- utility_box_01 — https://polyhaven.com/a/utility_box_01
- portable_generator — https://polyhaven.com/a/portable_generator
- propane_tank — https://polyhaven.com/a/propane_tank

## Modelos 3D gerados por IA para ROD (Manus, originais do projeto)
Referências geradas com gpt-image-2.5 e convertidas com image-to-3D:
rescue_ship.glb, crusher.glb (P2) e toxic_barrel.glb, drill_tower.glb, wrecked_hauler.glb (P1).

## Carros 3D gerados por IA para ROD (Manus, originais do projeto)
Referências 2D geradas por IA no estilo da capa (assets/models/cars-ref/*.png) e convertidas com image-to-3D (P2):
public/assets/cars/{sucateiro,rato,mamute,agulha}.glb (texturas reduzidas a 1024 px com gltf-transform; originais em assets/models/cars/).
Substituíveis por modelos próprios via public/assets/cars/cars.json ou pela garagem.
## Áudio gerado por IA para ROD (Manus, original do projeto)
music_race.mp3 (trilha em loop), loops engine_steady, tire_skid, brake_squeal (motor/pneus, com camada sintetizada em Web Audio) e efeitos: engine_loop, crash, explosion, boost, repair, scrap, beep, go,
crusher, toxic, ui, lap, win, lose, scrape, land.

## Fontes tipográficas
ManusCC0 (CC0 1.0), conforme `public/fonts/ManusCC0-LICENSE.txt`.

## Bibliotecas
three.js (MIT).

## Referências de inspiração (nenhum asset/código copiado)
- POD: Planet of Death (Ubisoft, 1997) — inspiração de gênero.
- Série MegaRace, especialmente MegaRace 2 — referência para a jogabilidade de corrida arcade em alta velocidade.
- The Urge for Gas — https://github.com/fredfontes/tufg (autoria de Fred Fontes) — referência de ciclo arcade.

## Notas de hospedagem
Destino: GitHub Pages do repositório público existente https://github.com/fredfontes/ROD (branch main, só tinha README).
Os assets ficam no próprio repositório (public/assets), com caminhos relativos, porque o Pages não acessa o CDN da Manus.
## Imagens de compartilhamento
- assets/share/og.png e assets/share/favicon.png — geradas por IA (Manus) para ROD.

## Rodada 0.02: carros e sons próprios
- Modelos 3D dos carros (`public/assets/cars/{sucateiro,rato,mamute,agulha}.glb`): gerados com IA (Manus, imagem → 3D) a partir das artes de referência do projeto (`assets/models/cars-ref/`), otimizados para web. As rodas são separadas e animadas em tempo de execução (`src/game/wheelSplit.ts`).
- Sons de motor por carro (`engine_steady`, `engine_rato`, `engine_mamute`, `engine_agulha`), derrapagem (`tire_skid`), freio (`brake_squeal`) e nitro (`nitro_loop`): gerados com IA (Manus) para o ROD, combinados com síntese Web Audio em `src/engine/audio.ts`.

## Ambientes das pistas (2026-11-28)
- Quatro imagens-conceito para orientar Poço 7 (megacidade sobre mina), Refinaria Tóxica (complexo químico), Fundição Rubra (altos-fornos) e Plataforma Ômega (megacidade/base de resgate), geradas por IA (Manus).
- Quatro panoramas ambientais originais — `assets/environments/sky/{poco7,refinaria,fundicao,plataforma}-panorama.png` — gerados por IA (Manus) e registrados no projeto. Os fundos do GitHub Pages são JPEGs otimizados em `public/assets/environments/sky/`, derivados desses PNGs. O panorama gerado para a Refinaria contém duas faixas duplicadas; a versão de runtime usa somente a faixa superior coerente, sem modificar o PNG-fonte.
- A arquitetura de pista também inclui torres procedurais de megacidade em Poço 7 e Plataforma Ômega; as estruturas fabris existentes foram mantidas em Refinaria Tóxica e Fundição Rubra. Nenhum asset, código ou pista de POD ou tufg foi copiado.
