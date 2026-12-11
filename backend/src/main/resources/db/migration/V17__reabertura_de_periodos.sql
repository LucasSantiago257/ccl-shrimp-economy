CREATE TABLE period_reopenings (
 closure_id BIGINT NOT NULL PRIMARY KEY,
 reopened_at DATETIME(6) NOT NULL,
 reopened_by VARCHAR(100) NOT NULL,
 reason VARCHAR(500) NOT NULL,
 FOREIGN KEY (closure_id) REFERENCES period_closures(id)
) ENGINE=InnoDB;

ALTER TABLE period_closures DROP INDEX date_from;

CREATE VIEW active_period_closures AS
SELECT c.id,c.date_from,c.date_to,c.closed_by
FROM period_closures c LEFT JOIN period_reopenings r ON r.closure_id=c.id
WHERE r.closure_id IS NULL;
