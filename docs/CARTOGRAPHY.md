# Maps of Khenchela: analysis, georeferencing, digitisation

2026-12-30. Four photographs were supplied. No coordinate, boundary or road was invented: what could not be placed is said to be missing.

## Result in short

| Photograph | Placed on the earth? | Use in the platform |
|---|---|---|
| 1. Wilaya road map | Yes, with a mean error of **3.9 km** (largest 11.3 km) | Background for comparison; 18 roads as `PRELIMINARY` |
| 2, 3, 4. Town plan of the INCT, 1/5000 | **No** | Street index as a list to check. Needs a flat scan, ground points and permission |

## Photograph 1: "Wilaya de Khenchela"

| Subject | Observation |
|---|---|
| Printed | Title, "NORD" arrow, scale bar 5-0-5-10 km, 21 commune names, thick and thin limits, grey shading of a central group, neighbouring wilayas (Oum El Bouaghi, Tébessa, Batna, Biskra, El Oued) |
| Handwritten | "Carte réseau routier – à remettre cellule SIG"; grey lines for national roads, orange for wilaya roads; RN 32, 80, 83, 88; CW 1, 2, 3, 7, 08, 09, 45, 45A, 149A, 172, 172A, perhaps 5A, and one illegible; El Meïta, Oglat El Baâra, "PK 74+400", "vers Ferkane" |
| Missing | Legend of the printed symbols, coordinate grid, date, author |
| Not on it | Neighbourhoods, green spaces, facilities |

**Georeferencing** (`gis/wilaya_map.py`, points in `gis/control_points_wilaya.csv`): 20 commune seats, fitted in EPSG:32632, output in EPSG:4326.

| Method | Mean error (RMSE) | Largest |
|---|---|---|
| Affine, on its own points | 2,830 m | 7,118 m |
| Affine, each point left out in turn | 3,484 m | 9,359 m |
| Thin plate spline, each point left out in turn (used) | 3,911 m, median 2,503 m | 11,286 m (Ouled Rechache) |

A spline always passes through its own points, so only the left-out figures mean anything. The reference coordinates agree in two open sources that probably share an origin, so they are not two independent checks. The printed scale bar gives 87 m per pixel, the control points 125.6 m: **the bar does not match the drawing**. The printed southern limit also differs strongly from OpenStreetMap's. The sheet is a diagram. It must not be used for boundaries or distances.

## Photographs 2, 3 and 4: town plan of the INCT

"KHENCHELA – plan de ville et agglomérations", 1/5000, 2016, dépôt légal 329, sheet 1 of 2. Letter and number grid (A–H, 1–12), full legend, street index. No printed coordinates were seen.

| Photograph | Content |
|---|---|
| 2 | Most of the sheet: title block, bypass, roads, green spaces, index. Blue pen lines with the number "23" in the north, black pen lines over streets in the east; the meaning of either is not stated |
| 3 | Legend: housing, uninhabited, green and wooded areas, market gardens, cemeteries, mosques, police, gendarmerie, civil protection, court, hospital, clinics, car parks, Sonelgaz, bus and taxi stations, commune hall, schools, post, Algérie Télécom, hotels, fuel, markets, youth centre, pool, sports hall, banks, insurance, Air Algérie, tunnel, commune limit |
| 4 | Western part, clean print: interchange, bypass, housing estates, street index |

Readable places: Cité Meliki, Arrous Hanafi, Moussa Reddah, 160 Logements, 18 and 16 Février, Charraben Lakhdar, El Wiam, Nasr; the industrial zone; the university residences; the centre; El Hamma and Baghai; the bypass and its interchange.

**Why it is not georeferenced.** The sheet was photographed folded on a car bonnet. The grid labels could be straightened to 0.02 of a cell, but the size of a cell in metres is not written, so no position follows. The meaning of the pen lines is not stated. They are not treated as limits.

**To do it properly:** a flat scan at 300 dpi of both sheets; at least eight points well spread and visible on the plan (roundabouts, the interchange), measured on the ground, ideally with a survey receiver; then the same script. At 1/5000 a good scan can give a few metres. The plan belongs to the INCT: **its permission is needed** before storing or publishing it. No image of it is in this repository.

`gis/data/street-index-khenchela.csv`: 36 street names with their grid cells, read from the photograph, in French as printed. A list for checking, without geometry.

## Reliability of each record

| Status | Meaning | Who can set it |
|---|---|---|
| `VERIFIED_OFFICIAL` | Compared with an official text or document, whose reference is recorded | Right `gis.verify` (system and GIS administrators) |
| `REFERENCE_DIGITIZED` | Drawn over a georeferenced source with known error | Those who edit the layer |
| `PRELIMINARY` | Useful, to be corrected | Those who edit the layer |
| `UNVERIFIED` | Default | |

Each record also keeps source, digitisation date, accuracy in metres, original coordinate system and author. A file can never declare itself official. Changing an official shape makes it `PRELIMINARY` again. A boundary already stored is never replaced by an import.

## Digitisation plan

| Layer | Today | Best source to obtain | Then |
|---|---|---|---|
| Municipal boundaries | 21 from OpenStreetMap, `UNVERIFIED` | Cadastre or INCT file | Import, compare, promote |
| Administrative districts | None | Decree and commune services | Draw, promote with the text's reference |
| Road network | 18 roads, `PRELIMINARY` | Direction des travaux publics; phone tracks | Redraw over imagery or tracks |
| Urban areas | None | Town planning documents (PDAU, POS) | Draw in *Neighbourhoods and districts* |
| Neighbourhoods | None; names readable on the INCT plan | Commune, INCT plan after permission | Draw, check names |
| Green spaces | Drawn by users | Field survey | Draw, measure |
| Public facilities | 18 kinds ready, no record | Field visit with a phone | Place, photograph |
| Environmental assets (containers, poles, points) | From the registers | Field survey | Position from the phone |

## Files

| File | Content | Import into |
|---|---|---|
| `gis/data/roads-preliminary.geojson` | 18 roads followed by hand on photograph 1 | Streets and roads |
| `gis/data/commune-boundaries-osm.geojson` | 21 polygons, © OpenStreetMap contributors, ODbL, state of 2026-09-29 | Commune boundaries |
| `gis/data/wilaya-accuracy.json` | Errors point by point | |
| `gis/data/street-index-khenchela.csv` | Street index | Not imported |

Nothing is imported automatically. In the application: *Map → Edit map → Import file*, check, then import. The script also makes the straightened picture and its description, added in *Map settings → Reference maps*. ODbL asks that the mention "© OpenStreetMap contributors" stay visible and that a database derived from it be shared under the same licence if it is published.

## Printed maps

A4 and A3, both ways, scales from 1:1,000 to 1:1,000,000, with title, logo, legend, scale bar, north arrow, date, source, coordinate system and notes. A warning that cannot be removed appears when a limit is not official, a line has an error above 100 m, or a reference map is shown. The scale is exact at the centre of the sheet when printed at 100 %; the drawing uses Web Mercator, so on a sheet covering the whole wilaya the scale varies by about 2 % from north to south.

## Backgrounds

| Provider | Terms to check before daily use |
|---|---|
| OpenStreetMap public tiles | Light use only, no bulk download, mention required |
| Esri World Imagery | Agreement with Esri for institutional use |
| Google Maps or Earth | Not used. Their pictures may not be copied or traced |
| Own tile server from OpenStreetMap data | No outside dependence; needs a server |

The choice and its licence are recorded in *Map settings → Base map*. The backgrounds could not be seen in the development environment.
