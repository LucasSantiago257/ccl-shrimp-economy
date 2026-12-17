-- Link the reapplied part of a later payment to its source, including
-- shared settlements. Avoid inferring payment type from synthetic timestamps.
ALTER TABLE settlements ADD COLUMN reapplied_from BIGINT NULL,
 ADD FOREIGN KEY (reapplied_from) REFERENCES settlements(id);
