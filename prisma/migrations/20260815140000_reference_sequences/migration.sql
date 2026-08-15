-- Human-facing reference numbers.
--
-- A sequence, not a count and not a timestamp. `SELECT max(number) + 1` and
-- `count(*) + 1` both collide the moment two applications are created in the
-- same instant, and two applications sharing a reference is the kind of defect
-- that surfaces in a call centre rather than in a test.
--
-- Sequences are non-transactional by design: a rolled-back transaction burns its
-- number rather than reusing it. That is the correct trade — a gap in the
-- reference series is harmless, a duplicate is not.

CREATE SEQUENCE IF NOT EXISTS application_number_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

COMMENT ON SEQUENCE application_number_seq IS
  'Feeds the NNNNNN part of APP-YYYY-NNNNNN. Gaps are expected and harmless.';

CREATE SEQUENCE IF NOT EXISTS customer_number_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

COMMENT ON SEQUENCE customer_number_seq IS
  'Feeds the NNNNNN part of CUS-NNNNNN.';
