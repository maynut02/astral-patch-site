-- Replace the correlated LATERAL LIMIT 1 lookup in translation_workbench with a
-- deduplicated pending-change join backed by a dedicated partial index so full
-- workbench scans read pending Korean changes once instead of rescanning them
-- per translation unit.
CREATE INDEX IF NOT EXISTS translation_changes_pending_latest_idx
    ON translation_changes (unit_id, source_version_id, created_at DESC, id DESC)
    WHERE locale = 'ko' AND status = 'pending';

CREATE OR REPLACE VIEW translation_workbench AS
SELECT
    src.unit_id,
    src.kind,
    src.namespace,
    src.unit_key,
    src.source_version_id,
    src.cn_s,
    src.en,
    src.jp,
    src.cn_t,
    src.source_fingerprint,
    tr.id AS translation_id,
    tr.text AS approved_text,
    tr.approved_source_version_id,
    (tr.approved_source_version_id = src.source_version_id) AS approved_for_current_source,
    tr.approved_by,
    tr.approved_at,
    latest_change.id AS latest_change_id,
    latest_change.status AS latest_change_status,
    latest_change.source_version_id AS latest_change_source_version_id,
    latest_change.proposed_text AS latest_proposed_text,
    latest_change.created_by AS latest_change_created_by,
    latest_change.created_at AS latest_change_created_at
FROM current_source_texts src
LEFT JOIN translations tr
    ON tr.unit_id = src.unit_id AND tr.locale = 'ko'
LEFT JOIN (
    SELECT DISTINCT ON (tc.unit_id, tc.source_version_id)
        tc.id,
        tc.unit_id,
        tc.status,
        tc.source_version_id,
        tc.proposed_text,
        tc.created_by,
        tc.created_at
    FROM translation_changes tc
    WHERE tc.locale = 'ko'
      AND tc.status = 'pending'
    ORDER BY tc.unit_id, tc.source_version_id, tc.created_at DESC, tc.id DESC
) latest_change
    ON latest_change.unit_id = src.unit_id
   AND latest_change.source_version_id = src.source_version_id;

ANALYZE translation_changes;
ANALYZE source_versions;
ANALYZE source_changes;
