# Credits

## Licence

OpenCongress is free software under the **GNU General Public License, version 3 or later**
(GPL-3.0-or-later). Modules copied from the engine's sister projects keep their origin in their
first line: the TOML reader, parameters, random numbers, fingerprints and texts from
[OpenStrata](https://github.com/sirmmo/openstrata), the realtime client from
[Lilienstern](https://github.com/sirmmo/lilienstern), the OpenRouter sign-in from OpenColumns.

## Data

The engine contains no historical data. The scenarios of
[Plenipotentiaries](https://github.com/sirmmo/plenipotentiaries) cite their sources in its
[DATA.md](https://github.com/sirmmo/plenipotentiaries/blob/main/DATA.md). Its maps are made from:

- [Natural Earth](https://www.naturalearthdata.com/): coasts, lakes and rivers, in the public domain.
  Made with Natural Earth.
- [OpenHistoricalMap](https://www.openhistoricalmap.org/): the states at each congress's date,
  © OpenHistoricalMap contributors, CC0.

## This site

Built by `docs/build.mjs` from `docs/pages/` with [marked](https://marked.js.org/) (MIT). Set in
Newsreader (Production Type) and Courier Prime (Alan Dague-Greene), both under the SIL Open Font
License (`fonts/`). The reference tables and the example congress are produced by the engine itself
each time the site is built.
