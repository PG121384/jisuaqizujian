export const LEDGER_KEY = 'utility_ledger_v1'
export const DAMAGED_LEDGER_KEY = 'utility_ledger_damaged_v1'

const FORMAT = 'utility-ledger'
const VERSION = 1
const DEFAULT_PRICES = { water: 4.5, electricity: 1.2 }
const READINGS = ['lastWater', 'waterUsed', 'lastElec', 'elecUsed']
const FEES = ['waterFee', 'elecFee', 'total']

export function emptyLedger() {
  return { format: FORMAT, version: VERSION, prices: { ...DEFAULT_PRICES }, rooms: [], history: [] }
}

export function validNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function normalizeName(name) {
  return name.trim().normalize('NFKC').toLowerCase()
}

export function makeRoom(id, name, water = 0, electricity = 0) {
  return {
    id,
    name,
    lastWater: water,
    waterUsed: water,
    lastElec: electricity,
    elecUsed: electricity,
  }
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function validReadings(record) {
  return READINGS.every((key) => validNumber(record[key]))
}

function validFee(value) {
  return value === null || (typeof value === 'string' && /^-?\d+\.\d{2}$/.test(value))
}

export function parseLedger(text) {
  return validateLedger(JSON.parse(text))
}

export function validateLedger(ledger) {
  if (ledger?.format !== FORMAT || ledger.version !== VERSION)
    throw new Error('备份格式或版本不支持。')
  if (!validNumber(ledger.prices?.water) || !validNumber(ledger.prices?.electricity)) {
    throw new Error('备份中的水电单价无效。')
  }
  if (!Array.isArray(ledger.rooms) || !Array.isArray(ledger.history)) {
    throw new Error('备份缺少房间或历史账单。')
  }

  const roomIds = new Set()
  for (const room of ledger.rooms) {
    if (!isText(room?.id) || !isText(room.name) || roomIds.has(room.id) || !validReadings(room)) {
      throw new Error('备份中有无效或重复的房间记录。')
    }
    roomIds.add(room.id)
  }

  const billIds = new Set()
  for (const bill of ledger.history) {
    if (
      !isText(bill?.id) ||
      billIds.has(bill.id) ||
      !roomIds.has(bill.roomId) ||
      !isText(bill.roomName) ||
      !isText(bill.time) ||
      !validReadings(bill) ||
      !FEES.every((key) => validFee(bill[key]))
    ) {
      throw new Error('备份中有无效、重复或无法关联房间的历史账单。')
    }
    billIds.add(bill.id)
  }
  return ledger
}

function legacyNumber(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const number = typeof value === 'string' ? Number(value) : value
  if (!validNumber(number)) throw new Error('旧账本中有无效的数字。')
  return number
}

function legacyReadings(record) {
  const lastWater = legacyNumber(record.lastWater, 0)
  const lastElec = legacyNumber(record.lastElec, 0)
  return {
    lastWater,
    waterUsed: legacyNumber(record.waterUsed, lastWater),
    lastElec,
    elecUsed: legacyNumber(record.elecUsed, lastElec),
  }
}

function readLegacyLedger(storage) {
  const ledger = emptyLedger()
  ledger.prices.water = legacyNumber(storage.getItem('utility_water_price'), DEFAULT_PRICES.water)
  ledger.prices.electricity = legacyNumber(
    storage.getItem('utility_elec_price'),
    DEFAULT_PRICES.electricity,
  )
  const oldRooms = JSON.parse(storage.getItem('roomsData') ?? '[]')
  const oldBills = JSON.parse(storage.getItem('utility_history') ?? '[]')
  const existingIds = new Set()
  for (const room of oldRooms) {
    const id = String(room.id)
    ledger.rooms.push({
      id,
      name: room.name?.trim() || `未命名房间 ${id}`,
      ...legacyReadings(room),
    })
    existingIds.add(id)
  }
  for (const [index, bill] of oldBills.entries()) {
    const roomId = String(bill.roomId)
    const roomName = bill.roomName?.trim() || `未命名房间 ${roomId}`
    const readings = legacyReadings(bill)
    if (!existingIds.has(roomId)) {
      ledger.rooms.push(makeRoom(roomId, roomName, readings.waterUsed, readings.elecUsed))
      existingIds.add(roomId)
    }
    ledger.history.push({
      id: `legacy-${bill.id}-${index}`,
      roomId,
      roomName,
      time: bill.time || '时间未记录',
      ...readings,
      ...Object.fromEntries(FEES.map((key) => [key, validFee(bill[key]) ? bill[key] : null])),
    })
  }
  return validateLedger(ledger)
}

export function readLedger(storage, raw) {
  return raw === null ? { ledger: readLegacyLedger(storage), previous: null } : JSON.parse(raw)
}

function decimal(value) {
  const [coefficient, exponent = '0'] = String(value).split('e')
  const [whole, fraction = ''] = coefficient.split('.')
  const scale = fraction.length - Number(exponent)
  const units = BigInt(whole + fraction)
  return scale < 0 ? { units: units * 10n ** BigInt(-scale), scale: 0 } : { units, scale }
}

function difference(last, current) {
  const previous = decimal(last)
  const next = decimal(current)
  const scale = Math.max(previous.scale, next.scale)
  const units =
    next.units * 10n ** BigInt(scale - next.scale) -
    previous.units * 10n ** BigInt(scale - previous.scale)
  return { units, scale }
}

function formatDecimal(units, scale) {
  const sign = units < 0n ? '-' : ''
  const digits = String(units < 0n ? -units : units).padStart(scale + 1, '0')
  return scale ? `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}` : sign + digits
}

function cents(usage, price) {
  const rate = decimal(price)
  const divisor = 10n ** BigInt(usage.scale + rate.scale)
  const scaled = usage.units * rate.units * 100n
  const rounded = ((scaled < 0n ? -scaled : scaled) + divisor / 2n) / divisor
  return scaled < 0n ? -rounded : rounded
}

export function calculateBill(room, prices) {
  const water = difference(room.lastWater, room.waterUsed)
  const electricity = difference(room.lastElec, room.elecUsed)
  const waterCents = cents(water, prices.water)
  const elecCents = cents(electricity, prices.electricity)
  const quantity = ({ units, scale }) =>
    formatDecimal(units, scale)
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '')
  return {
    waterQuantity: quantity(water),
    elecQuantity: quantity(electricity),
    waterFee: formatDecimal(waterCents, 2),
    elecFee: formatDecimal(elecCents, 2),
    total: formatDecimal(waterCents + elecCents, 2),
    lowerReading: water.units < 0n || electricity.units < 0n,
  }
}
