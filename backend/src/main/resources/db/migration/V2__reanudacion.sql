-- Vectores provisionales persistidos por fragmento. Nunca participan en recuperación.
CREATE TABLE staged_chunks (
 version_id uuid NOT NULL REFERENCES versions ON DELETE CASCADE,
 ordinal int NOT NULL,
 digest text NOT NULL,
 page_start int NOT NULL,
 page_end int NOT NULL,
 section text NOT NULL,
 content text NOT NULL,
 embedding vector(1024) NOT NULL,
 PRIMARY KEY(version_id,ordinal)
);
