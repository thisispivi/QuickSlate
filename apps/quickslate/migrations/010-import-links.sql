INSERT INTO attachment_links(note_id, attachment_id)
SELECT n.id, a.id
FROM notes n
CROSS JOIN LATERAL regexp_matches(n.content, '/api/attachments/([0-9a-f-]{36})', 'gi') AS link(parts)
JOIN attachments a ON a.user_id = n.user_id AND a.id::text = lower(link.parts[1])
ON CONFLICT DO NOTHING;
