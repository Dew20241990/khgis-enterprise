# Bringing existing data in

**The sample data is never imported.** The database starts with the 8 daïras, the 21 communes and the roles only.

| Data | How | State |
|---|---|---|
| Commune boundaries | *Daïras and communes → Import*: GeoJSON, KML, KMZ or zipped Shapefile, with the source and whether it is official | Screen written; server side tested; GeoJSON, KML and KMZ reading tested on small samples; Shapefile and official files not tested |
| Sectors | *Sectors → Import*, same formats; each shape is reviewed before it is saved | Same |
| Neighbourhoods, streets, routes, points, lamps, green spaces, other assets | *Map → Edit map → Import file*, same formats, with a trial check | GeoJSON tested end to end; other formats use the same reader as sectors |
| Employees, vehicles | Typed in the screens | No bulk import from Excel yet |
| Containers | Registered in batches of up to 500; the server gives the numbers | Tested |

Coordinates must be WGS 84. A Shapefile needs its `.prj` file in the zip.

## Maps of Khenchela

Files, sources and errors are in [CARTOGRAPHY](CARTOGRAPHY.md). An import keeps the reliability, accuracy, date and coordinate system written in each GeoJSON feature (`verification`, `accuracyM`, `digitizedOn`, `sourceCrs`, `source`), and marks the rest unverified.

## Changing the database structure

Add a new numbered file to `backend/database/migrations`; never edit one already applied (`migrate.sh` refuses it). Test on a restored backup, make a backup, then restart the services: migrations run before the API starts.
