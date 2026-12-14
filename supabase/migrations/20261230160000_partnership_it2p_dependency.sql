-- Correct the partnership return without changing the company rule or approving the map.
UPDATE erp_private.dependency_map_rules AS rule
SET dependency_code = 'IT2P_MAPPING',
    dependency_label = 'IT2P partnership return mapping'
FROM erp_private.dependency_map_versions AS version
WHERE rule.version_id = version.version_id
  AND version.version_label = 'ERP-DEPENDENCIES-UAT-1'
  AND rule.source_type = 'OBLIGATION'
  AND rule.source_code = 'Partnership'
  AND rule.dependency_code = 'IT2C_MAPPING';

-- Retain the identity and dates of the existing source links. Existing tasks
-- remain in the engagement history and follow the normal stale-task review.
UPDATE erp_private.client_dependency_sources AS source
SET dependency_code = rule.dependency_code
FROM erp_private.dependency_map_rules AS rule
JOIN erp_private.dependency_map_versions AS version USING (version_id)
WHERE source.version_id = rule.version_id
  AND version.version_label = 'ERP-DEPENDENCIES-UAT-1'
  AND source.source_type = rule.source_type
  AND source.source_code = rule.source_code
  AND source.source_type = 'OBLIGATION'
  AND source.source_code = 'Partnership'
  AND source.dependency_code = 'IT2C_MAPPING'
  AND rule.dependency_code = 'IT2P_MAPPING';
