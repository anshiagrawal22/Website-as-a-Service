-- Runs once when the Docker database is first created.
-- A separate database for the automated API tests, so they never touch your dev data.
CREATE DATABASE waas_test;
