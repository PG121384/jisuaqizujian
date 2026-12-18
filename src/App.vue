<script setup>
import { computed, reactive, ref, shallowRef } from 'vue'
import { ElButton, ElDialog, ElDrawer, ElMessage, ElMessageBox } from 'element-plus'
import {
  DAMAGED_LEDGER_KEY,
  LEDGER_KEY,
  calculateBill,
  emptyLedger,
  makeRoom,
  normalizeName,
  parseLedger,
  readLedger,
  validateLedger,
  validNumber,
} from './ledger.js'

const meters = [
  {
    label: '水表',
    unit: '吨',
    previous: 'lastWater',
    current: 'waterUsed',
    quantity: 'waterQuantity',
    fee: 'waterFee',
  },
  {
    label: '电表',
    unit: '度',
    previous: 'lastElec',
    current: 'elecUsed',
    quantity: 'elecQuantity',
    fee: 'elecFee',
  },
]

const ledger = shallowRef(emptyLedger())
const storageError = ref('')
const retryRequired = ref(false)
const previousLedger = shallowRef(null)
const priceDraft = ref(null)
const roomDrafts = reactive(new Map())
const addOpen = ref(false)
const newRoom = ref({ name: '', water: 0, electricity: 0 })
const addError = ref('')
const historyRoomId = ref(null)
const historyOpen = ref(false)
const fileInput = ref(null)
const readingBackup = ref(false)
const replacement = shallowRef(null)
const replacementOpen = ref(false)
let savedRaw = null

try {
  const storage = window.localStorage
  savedRaw = storage.getItem(LEDGER_KEY)
  const stored = readLedger(storage, savedRaw)
  previousLedger.value = stored.previous ?? null
  ledger.value = validateLedger(stored.ledger)
} catch {
  storageError.value = '本机账本读取失败。可以导入 JSON 备份，或恢复本机保留的上份账本。'
}

const historyRoom = computed(() => ledger.value.rooms.find(({ id }) => id === historyRoomId.value))
const roomHistory = computed(() =>
  ledger.value.history.filter(({ roomId }) => roomId === historyRoomId.value),
)
const editable = computed(() => !storageError.value && !retryRequired.value)
const cards = computed(() =>
  ledger.value.rooms.map((room) => {
    const draft = roomDrafts.get(room.id)
    const readings = draft ? parseReadings(room, draft) : room
    return { room, draft, bill: readings && calculateBill(readings, ledger.value.prices) }
  }),
)

function idForRecord() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
    part.toString(16).padStart(8, '0'),
  ).join('')
}

function persist(next, keepPrevious = false) {
  try {
    const storage = window.localStorage
    if (storage.getItem(LEDGER_KEY) !== savedRaw) {
      retryRequired.value = true
      ElMessage.error('本机账本已在另一个页面更新。请刷新后重试。')
      return false
    }
    const previous = keepPrevious && !storageError.value ? ledger.value : previousLedger.value
    const raw = JSON.stringify({ ledger: next, previous })
    if (keepPrevious && storageError.value && savedRaw !== null) {
      storage.setItem(DAMAGED_LEDGER_KEY, savedRaw)
    }
    storage.setItem(LEDGER_KEY, raw)
    savedRaw = raw
    ledger.value = next
    previousLedger.value = previous
    storageError.value = ''
    return true
  } catch {
    ElMessage.error('保存失败。请检查浏览器存储权限和剩余空间。')
    return false
  }
}

function nameError(name, exceptId) {
  if (!name) return '请输入房间号。'
  if (name.length > 40) return '房间号最多 40 个字符。'
  if (
    ledger.value.rooms.some(
      (room) => room.id !== exceptId && normalizeName(room.name) === normalizeName(name),
    )
  ) {
    return '这个房间号已存在。'
  }
  return ''
}

function openAdd() {
  newRoom.value = { name: '', water: 0, electricity: 0 }
  addError.value = ''
  addOpen.value = true
}

function addRoom() {
  const name = newRoom.value.name.trim()
  addError.value = nameError(name)
  if (addError.value) return
  const water = inputNumber(newRoom.value.water)
  const electricity = inputNumber(newRoom.value.electricity)
  if (!validNumber(water) || !validNumber(electricity)) {
    addError.value = '请填写大于或等于 0 的期初读数。'
    return
  }
  const room = makeRoom(idForRecord(), name, water, electricity)
  if (persist({ ...ledger.value, rooms: [...ledger.value.rooms, room] })) {
    addOpen.value = false
    ElMessage.success('已添加房间。')
  }
}

function inputNumber(value) {
  return value === '' || value === undefined || value === null ? NaN : Number(value)
}

function parseReadings(room, draft) {
  const baseline = draft.baseline ?? room
  const readings = {
    lastWater: inputNumber(baseline.lastWater),
    waterUsed: inputNumber(draft.waterUsed),
    lastElec: inputNumber(baseline.lastElec),
    elecUsed: inputNumber(draft.elecUsed),
  }
  return Object.values(readings).every(validNumber) ? readings : null
}

function editRoom(room, baseline = null) {
  const { name, waterUsed, elecUsed } = room
  roomDrafts.set(room.id, { name, waterUsed, elecUsed, baseline })
}

async function unlockBaseline(room) {
  try {
    await ElMessageBox.confirm(
      '调整底数会影响本期用量和费用。请在换表或纠正抄录错误时使用。已记账的历史记录会保留原读数。',
      '解锁上期底数',
      { confirmButtonText: '确认解锁', cancelButtonText: '取消', type: 'warning' },
    )
  } catch {
    return
  }
  const current = ledger.value.rooms.find(({ id }) => id === room.id)
  if (!current || !editable.value || roomDrafts.has(room.id)) return
  editRoom(current, { lastWater: current.lastWater, lastElec: current.lastElec })
}

function savePrices() {
  const water = inputNumber(priceDraft.value.water)
  const electricity = inputNumber(priceDraft.value.electricity)
  if (!validNumber(water) || !validNumber(electricity)) {
    ElMessage.error('水电单价必须是大于或等于 0 的数字。')
    return
  }
  if (persist({ ...ledger.value, prices: { water, electricity } })) {
    priceDraft.value = null
    ElMessage.success('已保存单价。')
  }
}

function saveRoomChanges(room, draft) {
  const name = draft.name.trim()
  const error = name !== room.name ? nameError(name, room.id) : ''
  if (error) {
    ElMessage.error(error)
    return
  }
  const readings = parseReadings(room, draft)
  if (!readings) {
    ElMessage.error('请填完整水电表读数，数值不能小于 0。')
    return
  }
  if (readings.waterUsed < readings.lastWater || readings.elecUsed < readings.lastElec) {
    ElMessage.error('本期读数不能低于上期底数。请核对读数。')
    return
  }
  const rooms = ledger.value.rooms.map((item) =>
    item.id === room.id ? { ...room, name, ...readings } : item,
  )
  if (persist({ ...ledger.value, rooms })) {
    roomDrafts.delete(room.id)
    ElMessage.success(draft.baseline ? '已保存读数并锁定底数。' : '已保存房间资料。')
  }
}

function recordBill(room, bill) {
  if (bill.lowerReading) {
    ElMessage.error('请先修改读数，本期不能低于上期。')
    return
  }
  const { id: roomId, name: roomName, ...readings } = room
  const entry = {
    ...readings,
    id: idForRecord(),
    roomId,
    roomName,
    time: new Date().toLocaleString('zh-CN', { hour12: false }),
    waterFee: bill.waterFee,
    elecFee: bill.elecFee,
    total: bill.total,
  }
  const rooms = ledger.value.rooms.map((item) =>
    item.id === room.id ? { ...item, lastWater: item.waterUsed, lastElec: item.elecUsed } : item,
  )
  if (persist({ ...ledger.value, rooms, history: [entry, ...ledger.value.history] })) {
    ElMessage.success(`已记账 ¥${bill.total}，本期读数已结转并锁定为下期底数。`)
  }
}

function showHistory(room) {
  historyRoomId.value = room.id
  historyOpen.value = true
}

async function deleteBill(bill) {
  try {
    await ElMessageBox.confirm('这笔账单会从历史记录中移除，当前抄表底数保持原值。', '删除账单', {
      confirmButtonText: '删除账单',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  if (
    persist({ ...ledger.value, history: ledger.value.history.filter(({ id }) => id !== bill.id) })
  ) {
    ElMessage.success('已删除账单。')
  }
}

function exportLedger() {
  const blob = new Blob([JSON.stringify(ledger.value, null, 2) + '\n'], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `水电费账本-${new Date().toLocaleDateString('sv-SE')}.json`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function prepareReplacement(next, title, label) {
  replacement.value = { next, title, label }
  replacementOpen.value = true
}

async function importFile(event) {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  readingBackup.value = true
  try {
    const next = parseLedger((await file.text()).replace(/^\uFEFF/, ''))
    prepareReplacement(next, '导入账本', file.name)
  } catch (error) {
    ElMessage.error(error instanceof SyntaxError ? '文件不是有效的 JSON 账本。' : error.message)
  } finally {
    readingBackup.value = false
  }
}

function restorePrevious() {
  try {
    const next = validateLedger(previousLedger.value)
    prepareReplacement(next, '恢复上份账本', '本机保留的账本')
  } catch {
    ElMessage.error('本机保留的账本无法读取。')
  }
}

function replaceLedger() {
  if (persist(replacement.value.next, true)) {
    priceDraft.value = null
    roomDrafts.clear()
    historyOpen.value = false
    replacementOpen.value = false
    ElMessage.success(`${replacement.value.title}成功。`)
  }
}
</script>

<template>
  <header class="site-header">
    <div class="site-header-inner">
      <span class="site-name">布莱恩的实验室</span>
      <div class="actions">
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          hidden
          @change="importFile"
        />
        <ElButton :disabled="!!storageError || retryRequired" @click="exportLedger"
          >导出账本</ElButton
        >
        <ElButton :loading="readingBackup" :disabled="retryRequired" @click="fileInput.click()"
          >导入账本</ElButton
        >
        <ElButton v-if="previousLedger" :disabled="retryRequired" @click="restorePrevious"
          >恢复上份账本</ElButton
        >
      </div>
    </div>
  </header>

  <main class="ledger-page">
    <header class="page-intro">
      <h1>水电费账本</h1>
      <p class="page-note">账本保存在当前浏览器，导出 JSON 后可在其他设备恢复。</p>
    </header>
    <p v-if="storageError || retryRequired" class="storage-error" role="alert">
      {{ retryRequired ? '本机账本已在另一个页面更新。请刷新后继续。' : storageError }}
    </p>

    <section class="panel prices" aria-labelledby="price-title">
      <h2 id="price-title">统一单价</h2>
      <form v-if="priceDraft" class="price-fields" @submit.prevent="savePrices">
        <label class="field">
          <span>水费（元/吨）</span>
          <input
            v-model="priceDraft.water"
            type="number"
            min="0"
            step="any"
            inputmode="decimal"
            required
          />
        </label>
        <label class="field">
          <span>电费（元/度）</span>
          <input
            v-model="priceDraft.electricity"
            type="number"
            min="0"
            step="any"
            inputmode="decimal"
            required
          />
        </label>
        <div class="actions">
          <ElButton @click="priceDraft = null">取消</ElButton>
          <ElButton type="primary" native-type="submit" :disabled="!editable">保存单价</ElButton>
        </div>
      </form>
      <template v-else>
        <dl class="rate-values">
          <div>
            <dt>水费</dt>
            <dd>¥{{ ledger.prices.water }} <small>/ 吨</small></dd>
          </div>
          <div>
            <dt>电费</dt>
            <dd>¥{{ ledger.prices.electricity }} <small>/ 度</small></dd>
          </div>
        </dl>
        <ElButton :disabled="!editable" @click="priceDraft = { ...ledger.prices }"
          >修改单价</ElButton
        >
      </template>
    </section>

    <section aria-labelledby="room-list-title">
      <div class="section-heading">
        <h2 id="room-list-title">
          房间 <span class="room-count">{{ ledger.rooms.length }}</span>
        </h2>
        <ElButton type="primary" :disabled="!editable" @click="openAdd">添加房间</ElButton>
      </div>

      <div v-if="!cards.length" class="panel empty">
        <h3>{{ storageError ? '等待恢复账本' : '还没有房间' }}</h3>
        <p v-if="!storageError">添加房间开始抄表，或导入旧账本恢复已有房间。</p>
      </div>

      <div v-else class="room-list">
        <article v-for="{ room, draft, bill } in cards" :key="room.id" class="panel room">
          <form @submit.prevent="draft && saveRoomChanges(room, draft)">
            <header class="room-header">
              <label v-if="draft" class="field room-name">
                <span>房间号</span>
                <input v-model="draft.name" maxlength="40" required />
              </label>
              <h3 v-else>{{ room.name }}</h3>
              <ElButton v-if="!draft" size="small" :disabled="!editable" @click="editRoom(room)">
                修改
              </ElButton>
            </header>
            <div class="baseline-controls">
              <span class="baseline-state" :class="{ 'is-unlocked': draft?.baseline }">
                {{ draft?.baseline ? '底数已解锁' : '底数已锁定' }}
              </span>
              <ElButton
                v-if="!draft"
                text
                size="small"
                :disabled="!editable"
                @click="unlockBaseline(room)"
              >
                解锁底数
              </ElButton>
            </div>
            <div class="meters">
              <section
                v-for="meter in meters"
                :key="meter.label"
                class="meter"
                :class="{ 'meter-electricity': meter.current === 'elecUsed' }"
              >
                <h4>{{ meter.label }}</h4>
                <div v-if="draft" class="reading-fields">
                  <label v-if="draft.baseline" class="field">
                    <span>{{ meter.label }}上期底数</span>
                    <input
                      v-model="draft.baseline[meter.previous]"
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      required
                    />
                  </label>
                  <dl v-else class="readings">
                    <div>
                      <dt>上期底数</dt>
                      <dd>{{ room[meter.previous] }}</dd>
                    </div>
                  </dl>
                  <label class="field">
                    <span>{{ meter.label }}本期</span>
                    <input
                      v-model="draft[meter.current]"
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      required
                    />
                  </label>
                </div>
                <dl v-else class="readings">
                  <div>
                    <dt>上期底数</dt>
                    <dd>{{ room[meter.previous] }}</dd>
                  </div>
                  <div>
                    <dt>本期读数</dt>
                    <dd>{{ room[meter.current] }}</dd>
                  </div>
                </dl>
                <div v-if="bill" class="meter-total">
                  <span>{{ bill[meter.quantity] }} {{ meter.unit }}</span>
                  <strong>¥{{ bill[meter.fee] }}</strong>
                </div>
              </section>
            </div>
            <p v-if="bill?.lowerReading" class="form-error" role="alert">
              本期读数低于上期，请核对读数。
            </p>
            <footer class="room-footer">
              <div class="total">
                <span>本期合计</span>
                <strong>{{ bill ? `¥${bill.total}` : '—' }}</strong>
              </div>
              <div v-if="draft" class="actions">
                <ElButton size="small" @click="roomDrafts.delete(room.id)">取消</ElButton>
                <ElButton size="small" type="primary" native-type="submit" :disabled="!editable">
                  {{ draft.baseline ? '保存并锁定' : '保存修改' }}
                </ElButton>
              </div>
              <div v-else class="actions">
                <ElButton size="small" @click="showHistory(room)">历史账单</ElButton>
                <ElButton
                  size="small"
                  type="primary"
                  :disabled="!editable || !!priceDraft || bill.lowerReading"
                  @click="recordBill(room, bill)"
                >
                  记账
                </ElButton>
              </div>
            </footer>
          </form>
        </article>
      </div>
    </section>

    <ElDialog v-model="addOpen" title="添加房间" width="min(420px, calc(100% - 32px))">
      <form @submit.prevent="addRoom">
        <label class="field">
          <span>房间号</span>
          <input
            v-model="newRoom.name"
            maxlength="40"
            placeholder="例如 301"
            required
            @input="addError = ''"
          />
        </label>
        <div class="initial-fields">
          <label class="field">
            <span>期初水表（吨）</span>
            <input
              v-model="newRoom.water"
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              required
            />
          </label>
          <label class="field">
            <span>期初电表（度）</span>
            <input
              v-model="newRoom.electricity"
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              required
            />
          </label>
        </div>
        <p v-if="addError" class="form-error" role="alert">{{ addError }}</p>
        <div class="dialog-actions actions">
          <ElButton @click="addOpen = false">取消</ElButton>
          <ElButton type="primary" native-type="submit" :disabled="!editable">添加</ElButton>
        </div>
      </form>
    </ElDialog>

    <ElDialog
      v-model="replacementOpen"
      :title="replacement?.title"
      width="min(460px, calc(100% - 32px))"
    >
      <template v-if="replacement">
        <p class="backup-file">{{ replacement.label }}</p>
        <dl class="backup-summary">
          <div>
            <dt>当前账本</dt>
            <dd>{{ ledger.rooms.length }} 间房 · {{ ledger.history.length }} 笔账单</dd>
          </div>
          <div>
            <dt>替换后</dt>
            <dd>
              {{ replacement.next.rooms.length }} 间房 ·
              {{ replacement.next.history.length }} 笔账单
            </dd>
          </div>
        </dl>
        <p class="page-note">
          确认后会替换房间、单价和历史账单。{{ storageError ? '' : '本机会保留当前已保存账本。' }}
        </p>
        <p v-if="priceDraft || roomDrafts.size" class="form-error">
          当前有未保存的编辑，替换时会清除这些修改。
        </p>
        <div class="dialog-actions actions">
          <ElButton @click="replacementOpen = false">取消</ElButton>
          <ElButton type="primary" :disabled="retryRequired" @click="replaceLedger"
            >确认替换</ElButton
          >
        </div>
      </template>
    </ElDialog>

    <ElDrawer
      v-model="historyOpen"
      :title="`${historyRoom?.name ?? ''} 历史账单`"
      size="min(100%, 660px)"
    >
      <p v-if="!roomHistory.length" class="page-note">这个房间还没有账单。</p>
      <ul v-else class="bill-list">
        <li v-for="entry in roomHistory" :key="entry.id" class="bill-entry">
          <div class="bill-heading">
            <div>
              <strong>{{ entry.roomName }}</strong><span class="bill-time">{{ entry.time }}</span>
            </div>
            <strong>{{ entry.total === null ? '—' : `¥${entry.total}` }}</strong>
          </div>
          <dl class="history-readings">
            <div>
              <dt>水表</dt>
              <dd>{{ entry.lastWater }} → {{ entry.waterUsed }}</dd>
              <dd>{{ entry.waterFee === null ? '—' : `¥${entry.waterFee}` }}</dd>
            </div>
            <div>
              <dt>电表</dt>
              <dd>{{ entry.lastElec }} → {{ entry.elecUsed }}</dd>
              <dd>{{ entry.elecFee === null ? '—' : `¥${entry.elecFee}` }}</dd>
            </div>
          </dl>
          <ElButton type="danger" link :disabled="!editable" @click="deleteBill(entry)"
            >删除账单</ElButton
          >
        </li>
      </ul>
    </ElDrawer>
  </main>
</template>

<style>
:root {
  font-family: 'Microsoft YaHei', system-ui, sans-serif;
  color: #20253b;
  background: #f6f6fb;
  font-synthesis: none;
  --ledger-ink: #20253b;
  --ledger-muted: #4e5a70;
  --ledger-border: #dce2ef;
  --el-color-primary: #4d5189;
  --el-color-primary-light-3: #666ca3;
  --el-color-primary-light-5: #858bb6;
  --el-color-primary-light-7: #bcc0dc;
  --el-color-primary-light-8: #dce0f0;
  --el-color-primary-light-9: #eff0f8;
  --el-color-primary-dark-2: #3c3f69;
  --el-border-radius-base: 10px;
  --el-font-family: 'Microsoft YaHei', system-ui, sans-serif;
}

body {
  margin: 0;
  min-height: 100vh;
  background: url('/lab-background.webp') center / cover no-repeat fixed;
}
</style>

<style scoped>
.ledger-page {
  box-sizing: border-box;
  max-width: 1220px;
  margin: auto;
  padding: 0 26px 64px;
}
.site-header {
  position: sticky;
  top: 0;
  z-index: 10;
  background: rgba(255, 255, 255, 0.76);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(100, 111, 168, 0.18);
  box-shadow: 0 5px 20px rgba(44, 51, 88, 0.06);
}
.site-header-inner,
.section-heading,
.room-header,
.room-footer,
.bill-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.site-header-inner {
  max-width: 1220px;
  min-height: 66px;
  margin: auto;
  padding: 8px 26px;
  box-sizing: border-box;
}
.site-name {
  color: var(--ledger-ink);
  font-size: 1.11rem;
  font-weight: 700;
  letter-spacing: 0.03em;
}
.site-header .actions :deep(.el-button) {
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.73);
}
.site-header .actions :deep(.el-button:not(.is-disabled):hover) {
  background: var(--el-color-primary-light-9);
}
.page-intro {
  padding: 44px 0 29px;
  text-align: center;
}
h1,
h2,
h3,
h4,
p,
dl,
dd {
  margin: 0;
}
h1 {
  font-size: clamp(1.9rem, 4vw, 2.65rem);
  line-height: 1.2;
  letter-spacing: -0.035em;
}
h2 {
  font-size: 1.1rem;
}
h3 {
  font-size: 1.3rem;
  overflow-wrap: anywhere;
}
h4 {
  font-size: 0.95rem;
  margin-bottom: 7px;
}
.page-note,
dt,
.field span,
.total span {
  color: var(--ledger-muted);
  font-size: 0.875rem;
  line-height: 1.5;
}
.page-intro .page-note {
  margin-top: 10px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.panel {
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.85);
  border-radius: 24px;
  box-shadow: 0 8px 28px rgba(44, 51, 88, 0.09);
}
.prices {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 26px;
  padding: 18px 20px;
  margin-bottom: 26px;
}
.prices > :last-child {
  margin-left: auto;
}
.rate-values,
.price-fields {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 12px 24px;
}
.rate-values div {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.rate-values dd {
  font-weight: 650;
}
.rate-values small {
  font-weight: 400;
  color: var(--ledger-muted);
}
.section-heading {
  margin-bottom: 12px;
}
.room-count {
  padding-left: 4px;
  color: var(--ledger-muted);
  font-weight: 500;
}
.empty {
  text-align: center;
  padding: 52px 20px;
}
.empty p {
  margin: 8px 0 0;
  color: var(--ledger-muted);
  font-size: 0.9rem;
  line-height: 1.5;
}
.room-list {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
}
.room {
  padding: 12px;
  min-width: 0;
  border-radius: 19px;
}
.room-header {
  margin-bottom: 4px;
}
.room-header h3 {
  min-width: 0;
  font-size: 1.12rem;
}
.baseline-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 27px;
  margin-bottom: 6px;
}
.baseline-controls :deep(.el-button) {
  min-height: 27px;
  padding-inline: 6px;
}
.baseline-state {
  padding: 4px 8px;
  border-radius: 999px;
  color: #444d73;
  background: #e9edf8;
  font-size: 0.75rem;
  line-height: 1.35;
}
.baseline-state.is-unlocked {
  color: #774711;
  background: #fff0d8;
}
.room-name {
  flex: 1;
  max-width: 300px;
}
.meters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.meter {
  padding: 8px;
  background: #eef6fb;
  border-radius: 12px;
  min-width: 0;
}
.meter-electricity {
  background: #f3effa;
}
.reading-fields,
.readings {
  display: grid;
  gap: 4px;
}
.readings div {
  display: flex;
  justify-content: space-between;
  gap: 3px 5px;
  flex-wrap: wrap;
}
.meter dt,
.meter .field span {
  font-size: 0.775rem;
}
.readings dd,
.meter-total {
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.meter-total {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  justify-content: space-between;
  border-top: 1px solid var(--ledger-border);
  margin-top: 7px;
  padding-top: 6px;
}
.room-footer {
  margin-top: 10px;
  gap: 7px;
}
.room-footer .actions {
  gap: 5px;
}
.total {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.total strong {
  font-size: 1.18rem;
  color: #41477a;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.field {
  display: grid;
  gap: 5px;
}
.field input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid #aab5cb;
  border-radius: 8px;
  color: var(--ledger-ink);
  font: inherit;
  font-size: 0.94rem;
  background: #fff;
}
.field input:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.price-fields input {
  max-width: 150px;
}
.initial-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}
.form-error {
  color: #ab3028;
  margin-top: 10px;
  font-size: 0.875rem;
  line-height: 1.5;
}
.storage-error {
  border: 1px solid #d9a49e;
  color: #912920;
  background: #fff4f1;
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 16px;
}
.dialog-actions {
  justify-content: flex-end;
  margin-top: 18px;
}
.backup-file {
  overflow-wrap: anywhere;
  font-weight: 600;
}
.backup-summary {
  display: grid;
  gap: 8px;
  margin: 14px 0;
}
.backup-summary > div {
  display: flex;
  gap: 16px;
  justify-content: space-between;
  flex-wrap: wrap;
}
.bill-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 12px;
}
.bill-entry {
  min-width: 0;
  border: 1px solid var(--ledger-border);
  border-radius: 14px;
  padding: 12px;
  overflow-wrap: anywhere;
}
.bill-time {
  margin-left: 8px;
  color: var(--ledger-muted);
  font-size: 0.85rem;
}
.history-readings {
  display: grid;
  gap: 5px;
  margin: 10px 0 4px;
}
.history-readings div {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) minmax(55px, auto);
  gap: 8px;
  align-items: baseline;
}
.history-readings dd:last-child {
  text-align: right;
}

@media (max-width: 1099px) {
  .room-list {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 859px) {
  .room-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 599px) {
  .room-list {
    grid-template-columns: 1fr;
  }
  body {
    background-position: 37% center;
  }
  .site-header-inner {
    gap: 8px;
    min-height: 56px;
    padding: 9px 14px;
  }
  .site-name {
    font-size: 1rem;
  }
  .ledger-page {
    padding: 0 14px 42px;
  }
  .page-intro {
    padding: 27px 0 21px;
  }
  .prices {
    padding: 14px;
  }
  .prices > :last-child {
    margin-left: 0;
  }
  .room {
    padding: 13px;
  }
  .site-header :deep(.el-button),
  .room :deep(.el-button) {
    min-height: 44px;
    padding-inline: 10px;
  }
  .field input {
    min-height: 44px;
    font-size: 1rem;
  }
  .meter {
    padding: 9px;
  }
  .rate-values {
    gap: 8px 12px;
  }
  .bill-time {
    display: block;
    margin-left: 0;
  }
}
</style>
