import {
  PARTY_CHARACTER_IDS,
  getPartyCharacterImage,
  isPlayablePartyCharacterId,
  type PartyCharacter,
  type PartyGameCharacterId
} from '../../shared/types/party.ts'

export interface PartyCharacterTextRow {
  unit_key: string
  text: string
}

// Live STRCharacter audit: 3-digit base IDs (100..999) having both {id}0 (name) and {id}1 (nickname)
// match playable heroes cleanly while excluding 4-digit PvE enemies/NPCs/bosses (1001..2027).
const DISCOVERABLE_CHARACTER_KEY_PATTERN = /^([1-9][0-9]{2})([01])$/

export function buildPartyCharacters(
  rows: readonly PartyCharacterTextRow[],
  baselineIds: readonly string[] = PARTY_CHARACTER_IDS
): PartyCharacter[] {
  const texts = new Map<string, string>()
  const nameIds = new Set<string>()
  const nicknameIds = new Set<string>()

  for (const row of rows) {
    const key = typeof row.unit_key === 'string' ? row.unit_key.trim() : ''
    if (!key) continue
    const text = typeof row.text === 'string' ? row.text.trim() : ''
    texts.set(key, text)

    const match = DISCOVERABLE_CHARACTER_KEY_PATTERN.exec(key)
    if (!match) continue
    const [, baseId, suffix] = match
    if (!baseId) continue
    if (suffix === '0') {
      if (text) nameIds.add(baseId)
    } else if (suffix === '1') {
      nicknameIds.add(baseId)
    }
  }

  const ids = new Set<PartyGameCharacterId>()
  for (const id of baselineIds) {
    if (isPlayablePartyCharacterId(id)) ids.add(id)
  }
  for (const id of nameIds) {
    if (nicknameIds.has(id) && isPlayablePartyCharacterId(id)) ids.add(id)
  }

  return [...ids]
    .sort((a, b) => Number(a) - Number(b))
    .map(id => ({
      id,
      name: texts.get(`${id}0`) || `캐릭터 #${id}`,
      nickname: texts.get(`${id}1`) || '',
      image: getPartyCharacterImage(id)
    }))
}
