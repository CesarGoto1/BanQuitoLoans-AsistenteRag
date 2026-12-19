CREATE TABLE source_pages (
    version_id uuid NOT NULL REFERENCES versions ON DELETE CASCADE,
    page integer NOT NULL CHECK (page > 0),
    printed_page text NOT NULL,
    useful_characters integer NOT NULL,
    method text NOT NULL,
    status text NOT NULL,
    PRIMARY KEY (version_id, page)
);
