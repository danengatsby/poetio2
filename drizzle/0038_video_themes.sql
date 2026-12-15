-- Keep the editorial-history triggers from recording schema backfills as edits.
DROP TRIGGER history_video_insert;
DROP TRIGGER history_video_update;
DROP TRIGGER history_video_delete;

ALTER TABLE videos ADD COLUMN themes TEXT NOT NULL DEFAULT '[]';
ALTER TABLE videos ADD COLUMN content_language TEXT NOT NULL DEFAULT 'ro';
ALTER TABLE videos ADD COLUMN audio_language TEXT NOT NULL DEFAULT 'ro';

UPDATE videos SET themes='["iubire","speranță"]' WHERE id='1e594392-995c-4c12-b29e-1e84687f377e' AND themes='[]';
UPDATE videos SET themes='["iubire","visuri"]' WHERE id='0dea6c8d-0867-4371-8552-2e4c8debfd27' AND themes='[]';
UPDATE videos SET themes='["iubire","iertare","amintiri"]' WHERE id='90e1f26e-1f4a-466e-bed2-69beb612ac08' AND themes='[]';
UPDATE videos SET themes='["iubire","dor"]' WHERE id='61121ab0-c21e-42bc-8af1-e64bb191e9c8' AND themes='[]';
UPDATE videos SET themes='["amintiri","copilărie","mister"]' WHERE id='386cbe99-91e0-4325-abcd-0e42edf84c66' AND themes='[]';
UPDATE videos SET themes='["iubire","libertate"]' WHERE id='9236af2a-f00d-4bfe-8cc6-bac50dd7b3a5' AND themes='[]';
UPDATE videos SET themes='["singurătate","visuri"]' WHERE id='02b7d26f-e21a-4c4e-a411-2b7421230087' AND themes='[]';
UPDATE videos SET themes='["singurătate","speranță"]' WHERE id='aa4098f5-d8fb-4a7f-9578-b4f3983fb28f' AND themes='[]';
UPDATE videos SET themes='["iubire","amintiri","despărțire"]' WHERE id='9290fec7-e1a4-4a96-909e-7d091d23d2a7' AND themes='[]';
UPDATE videos SET themes='["iubire","dor","visuri"]' WHERE id='1b6e5b7e-ffb7-454e-bb8b-4c5cb35e7f27' AND themes='[]';
UPDATE videos SET themes='["iubire","dor"]' WHERE id='f4f75ad0-4d40-4a02-9b7e-31df8f3daf58' AND themes='[]';
UPDATE videos SET themes='["iubire","dor","speranță"]' WHERE id='77c04953-8f09-4d02-9650-264070102543' AND themes='[]';
UPDATE videos SET themes='["iubire","iertare","visuri"]' WHERE id='dccee8b1-576a-4db5-b585-00fd33378496' AND themes='[]';
UPDATE videos SET themes='["iubire","iertare","speranță"]' WHERE id='81b65b16-3c6d-4f37-86c5-f1aae99a8f12' AND themes='[]';
UPDATE videos SET themes='["iubire","despărțire","visuri"]' WHERE id='c240db06-745d-4bd1-9b06-2f8a50cd481d' AND themes='[]';
UPDATE videos SET themes='["iubire","dor","speranță"]' WHERE id='50280d56-3064-48f3-bdf8-2ef1e428f7a4' AND themes='[]';
UPDATE videos SET themes='["iubire","speranță","visuri"]' WHERE id='31bae3f1-7f38-4974-93ba-de84573c409f' AND themes='[]';
UPDATE videos SET themes='["iubire","dor","speranță"]' WHERE id='08941238-98d2-471b-8ce1-7aabb90052fc' AND themes='[]';
UPDATE videos SET themes='["mister","visuri"]' WHERE id='c6973116-1aa3-4f8c-b25a-8e8e8dc5ade8' AND themes='[]';
UPDATE videos SET themes='["mister","visuri","speranță"]' WHERE id='fc66dab8-2089-4b6e-8f39-d0dc390fffe4' AND themes='[]';

-- Future editorial snapshots include the new filter and language fields.
CREATE TRIGGER history_video_insert AFTER INSERT ON videos BEGIN
  INSERT INTO content_history (kind, entity_id, revision, event, title, snapshot, recorded_at)
  VALUES ('video', NEW.id, NEW.revision, 'saved', NEW.title,
    json_object('id', NEW.id, 'title', NEW.title, 'author', NEW.author, 'description', NEW.description,
      'file_id', NEW.file_id, 'subtitle_text', NEW.subtitle_text, 'subtitle_language', NEW.subtitle_language,
      'themes', json(NEW.themes), 'content_language', NEW.content_language, 'audio_language', NEW.audio_language,
      'revision', NEW.revision, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at),
    CAST(strftime('%s','now') AS INTEGER)*1000);
END;

CREATE TRIGGER history_video_update AFTER UPDATE ON videos BEGIN
  INSERT INTO content_history (kind, entity_id, revision, event, title, snapshot, recorded_at)
  VALUES ('video', NEW.id, NEW.revision, 'saved', NEW.title,
    json_object('id', NEW.id, 'title', NEW.title, 'author', NEW.author, 'description', NEW.description,
      'file_id', NEW.file_id, 'subtitle_text', NEW.subtitle_text, 'subtitle_language', NEW.subtitle_language,
      'themes', json(NEW.themes), 'content_language', NEW.content_language, 'audio_language', NEW.audio_language,
      'revision', NEW.revision, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at),
    CAST(strftime('%s','now') AS INTEGER)*1000);
END;

CREATE TRIGGER history_video_delete AFTER DELETE ON videos BEGIN
  INSERT INTO content_history (kind, entity_id, revision, event, title, snapshot, recorded_at)
  VALUES ('video', OLD.id, OLD.revision, 'deleted', OLD.title,
    json_object('id', OLD.id, 'title', OLD.title, 'author', OLD.author, 'description', OLD.description,
      'file_id', OLD.file_id, 'subtitle_text', OLD.subtitle_text, 'subtitle_language', OLD.subtitle_language,
      'themes', json(OLD.themes), 'content_language', OLD.content_language, 'audio_language', OLD.audio_language,
      'revision', OLD.revision, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at),
    CAST(strftime('%s','now') AS INTEGER)*1000);
END;
