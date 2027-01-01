-- Vectors of the old search model can't be compared with those of the new one. The server makes them again.
UPDATE "chunks" SET "embedding" = NULL;
