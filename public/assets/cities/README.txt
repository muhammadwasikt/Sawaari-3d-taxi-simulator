Sawari city maps
================

These files are databases derived from Overture Maps Foundation data, release
2026-12-16.0 (buildings, transportation and base themes). That data includes
OpenStreetMap data, (c) OpenStreetMap contributors, and data from Microsoft ML
Buildings, Google Open Buildings, USGS Lidar, TomTom and
doi:10.5281/zenodo.8174931 (CC BY 4.0).

The files in this folder are made available under the Open Database License
(ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/

What was changed: features were clipped to about 1 km around the city centre,
coordinates were converted to metres and rounded to 10 cm, short road links
were merged, road widths were estimated, buildings were trimmed where they
overlapped roads, and missing building heights were estimated. Walls and columns
were added under building parts that would hang in the air.
The scripts are scripts/fetch-overture.py and scripts/build-city-data.mjs
(with scripts/lib/carry.mjs).
