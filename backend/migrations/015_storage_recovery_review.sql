CREATE OR REPLACE VIEW storage_recovery_review AS
SELECT o.id AS operation_id,o.asset_id,o.action,o.destination,o.started_at,
       a.provider AS current_provider,a.object_key AS current_key,a.status AS asset_status,
       a.deletion_started_at,
       (SELECT count(*) FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS reference_count,
       CASE WHEN o.action='delete' THEN 'verify_physical_deletion_before_retry'
            ELSE 'verify_source_and_destination_before_retry' END AS required_review
FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id
WHERE o.state='failed' OR (o.state='running' AND o.started_at<now()-interval '15 minutes');
