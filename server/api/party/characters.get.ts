import { PARTY_CHARACTER_IDS, type PartyCharacter } from '#shared/types/party'
import { withDatabaseRetry } from '../../utils/database'
import { buildPartyCharacters, type PartyCharacterTextRow } from '../../utils/party-characters'

export default defineCachedEventHandler(async (): Promise<PartyCharacter[]> => {
  const baselineKeys = PARTY_CHARACTER_IDS.flatMap(id => [`${id}0`, `${id}1`])
  const rows = await withDatabaseRetry(database => database<PartyCharacterTextRow[]>`
    SELECT src.unit_key,
      COALESCE(NULLIF(btrim(tr.text), ''), NULLIF(btrim(src.en), ''),
        NULLIF(btrim(src.cn_s), ''), '') AS text
    FROM current_source_texts src
    LEFT JOIN translations tr ON tr.unit_id = src.unit_id AND tr.locale = 'ko'
    WHERE src.kind = 'str' AND src.namespace = 'STRCharacter'
      AND (
        src.unit_key ~ '^[1-9][0-9]{2}[01]$'
        OR src.unit_key IN ${database(baselineKeys)}
      )
  `)
  return buildPartyCharacters(rows)
}, { maxAge: 300, swr: false })
