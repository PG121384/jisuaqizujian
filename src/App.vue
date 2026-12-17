<script setup>
import { ref, watch, computed } from 'vue'

// ==================== 1. 常量与默认配置 ====================
// 把缓存的 key 集中管起来，防止后面读写时拼错字母
//历史记录抽屉标签
const STORAGE_KEYS = {
  //房间数据初始化显示数据
  ROOMS: 'roomsData',
  //水费抽屉 初始化水费单价
  WATER_PRICE: 'utility_water_price',
  //电费抽屉 初始化电费单价
  ELEC_PRICE: 'utility_elec_price',
  //历史记录抽屉 初始化历史记录
  HISTORY: 'utility_history',
}

const DEFAULT_ROOMS = [
  { id: 1, name: '101室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
  { id: 2, name: '102室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
  { id: 3, name: '201室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
]

// ==================== 2. 响应式数据（读取缓存） ====================
const waterPrice = ref(Number(localStorage.getItem(STORAGE_KEYS.WATER_PRICE)) || 4.5)
const elecPrice = ref(Number(localStorage.getItem(STORAGE_KEYS.ELEC_PRICE)) || 1.2)

const savedRooms = localStorage.getItem(STORAGE_KEYS.ROOMS)
const rooms = ref(savedRooms ? JSON.parse(savedRooms) : DEFAULT_ROOMS)
const savedHistory = localStorage.getItem(STORAGE_KEYS.HISTORY)
const historyList = ref(savedHistory ? JSON.parse(savedHistory) : [])
const drawerVisible = ref(false) // 1. 总开关：控制抽屉开/关（就是你说的 flag）
const activeRoom = ref(null) // 2. 记事本：记住当前点开的是哪间房

// ==================== 3. 自动保存（监听变化） ====================
watch(waterPrice, (val) => {
  localStorage.setItem(STORAGE_KEYS.WATER_PRICE, val)
})

watch(elecPrice, (val) => {
  localStorage.setItem(STORAGE_KEYS.ELEC_PRICE, val)
})

watch(
  rooms,
  (val) => {
    localStorage.setItem(STORAGE_KEYS.ROOMS, JSON.stringify(val))
  },
  { deep: true },
)

watch(
  historyList,
  (val) => {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(val))
  },
  { deep: true },
)

// ==================== 4. 计算逻辑（纯函数） ====================
// 用量
const getWaterUsed = (room) => room.waterUsed - room.lastWater
const getElecUsed = (room) => room.elecUsed - room.lastElec

// 费用（复用上面的用量函数，不重复写减法）
const getWaterFee = (room) => getWaterUsed(room) * waterPrice.value
const getElecFee = (room) => getElecUsed(room) * elecPrice.value
const getRoomTotal = (room) => getWaterFee(room) + getElecFee(room)
const currentRoomHistory = computed(() => {
  if (!activeRoom.value) return []
  return historyList.value.filter((item) => item.roomId === activeRoom.value.id)
})

// ==================== 5. 按钮交互动作 ====================
// 保存已抄写的水表电表数据，并记录到历史记录中
const saveRoom = (room) => {
  // 下一步在这里写具体逻辑
  historyList.value.unshift({
    id: Date.now(),
    roomId: room.id,
    time: new Date().toLocaleString(),
    roomName: room.name,
    waterUsed: room.waterUsed,
    lastWater: room.lastWater,
    elecUsed: room.elecUsed,
    lastElec: room.lastElec,
    waterFee: getWaterFee(room).toFixed(2), // 补这 3 行
    elecFee: getElecFee(room).toFixed(2),
    total: getRoomTotal(room).toFixed(2),
  })
  room.lastWater = room.waterUsed

  room.lastElec = room.elecUsed
}
// 删除某条历史记录
const deleteHistory = (id) => {
  historyList.value = historyList.value.filter((item) => item.id !== id)
}
// 拉出侧边抽屉
const openHistory = (room) => {
  activeRoom.value = room // 告诉抽屉：现在要看这间房
  drawerVisible.value = true // 把抽屉拉出来
}
</script>

<template>
  <div class="page-container">
    <!-- 顶部：统一单价设置 -->
    <div class="price-section">
      <div class="price-item">
        <span>统一水费单价（元/吨）：</span>
        <el-input-number v-model="waterPrice" :min="0" :precision="2" />
      </div>
      <div class="price-item">
        <span>统一电费单价（元/度）：</span>
        <el-input-number v-model="elecPrice" :min="0" :precision="2" />
      </div>
    </div>

    <hr class="divider" />

    <!-- 主体：房间卡片列表 -->
    <el-card v-for="room in rooms" :key="room.id" class="room-card">
      <div class="room-header">
        <el-input v-model="room.name" class="room-name-input" />
      </div>

      <el-row :gutter="20">
        <!-- 水表区 -->
        <el-col :span="12">
          <p>
            上期水底表：
            <el-input-number
              v-model="room.lastWater"
              :min="0"
              :controls="false"
              class="meter-input"
            />
          </p>
          <p>
            本期水表：
            <el-input-number
              v-model="room.waterUsed"
              :min="0"
              :controls="false"
              class="meter-input"
            />
          </p>
          <p>用水量（吨）：{{ getWaterUsed(room) }}</p>
          <p>应收水费：{{ getWaterFee(room).toFixed(2) }} 元</p>
        </el-col>

        <!-- 电表区 -->
        <el-col :span="12">
          <p>
            上期电底表：
            <el-input-number
              v-model="room.lastElec"
              :min="0"
              :controls="false"
              class="meter-input"
            />
          </p>
          <p>
            本期电表：
            <el-input-number
              v-model="room.elecUsed"
              :min="0"
              :controls="false"
              class="meter-input"
            />
          </p>
          <p>用电量（度）：{{ getElecUsed(room) }}</p>
          <p>应收电费：{{ getElecFee(room).toFixed(2) }} 元</p>
        </el-col>
      </el-row>

      <div class="room-footer">
        <span class="total-text">合计：{{ getRoomTotal(room).toFixed(2) }} 元</span>
        <div>
          <el-button @click="openHistory(room)">历史记录</el-button>
          <el-button type="primary" @click="saveRoom(room)">保存当前</el-button>
        </div>
      </div>
    </el-card>
    <!-- 共用的历史记录侧边抽屉（放在 v-for 外面） -->
    <el-drawer
      v-model="drawerVisible"
      :title="activeRoom ? `${activeRoom.name} - 历史抄表账单` : '历史账单'"
      size="55%"
    >
      <el-table :data="currentRoomHistory" stripe border>
        <el-table-column prop="time" label="抄表时间" width="170" />
        <el-table-column label="水表 (上期→本期)">
          <template #default="{ row }"> {{ row.lastWater }} → {{ row.waterUsed }} </template>
        </el-table-column>
        <el-table-column label="电表 (上期→本期)">
          <template #default="{ row }"> {{ row.lastElec }} → {{ row.elecUsed }} </template>
        </el-table-column>
        <el-table-column prop="waterFee" label="水费(元)" width="90" />
        <el-table-column prop="elecFee" label="电费(元)" width="90" />
        <el-table-column prop="total" label="合计(元)" width="95" />
        <el-table-column label="操作" width="80">
          <template #default="{ row }">
            <el-button type="danger" link @click="deleteHistory(row.id)"> 删除 </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<style scoped>
.page-container {
  padding: 40px;
}

.price-section {
  display: flex;
  gap: 32px;
  align-items: center;
}

.divider {
  margin: 24px 0;
}

.room-card {
  margin-bottom: 16px;
}

.room-header {
  margin-bottom: 12px;
}

.room-name-input {
  width: 120px;
}

.meter-input {
  width: 100px;
}

.room-footer {
  margin-top: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.total-text {
  font-weight: bold;
  font-size: 16px;
}
</style>
