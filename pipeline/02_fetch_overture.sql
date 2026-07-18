-- Step: fetch Overture Maps building footprints for the bbox with DuckDB.
-- Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
-- Pin overture.release in config.yaml, then query
-- s3://overturemaps-us-west-2/release/<release>/theme=buildings/type=building/*
-- filtered on the bbox columns, and write data/overture_buildings.parquet.
INSTALL spatial; LOAD spatial;
INSTALL httpfs;  LOAD httpfs;
SELECT 'not implemented yet' AS status;
