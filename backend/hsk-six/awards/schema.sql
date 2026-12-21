CREATE TABLE IF NOT EXISTS hsk6.certificate_decisions (
 attempt_id bigint PRIMARY KEY REFERENCES hsk6.attempts(id),
 user_id bigint NOT NULL,
 reviewed_by bigint NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 decision text NOT NULL CHECK(decision IN ('approved','rejected','revoked')),
 serial text UNIQUE,
 name_on_pdf text NOT NULL,
 name_zh text NOT NULL DEFAULT '',
 student_code text NOT NULL,
 level smallint NOT NULL CHECK (level BETWEEN 1 AND 6),
 score smallint NOT NULL CHECK (score BETWEEN 60 AND 100),
 pdf bytea,
 revoked_by bigint,
 revoked_at timestamptz,
 CHECK ((decision='rejected' AND serial IS NULL AND pdf IS NULL) OR
        (decision IN ('approved','revoked') AND serial IS NOT NULL AND pdf IS NOT NULL))
);
REVOKE ALL ON hsk6.certificate_decisions FROM PUBLIC;
