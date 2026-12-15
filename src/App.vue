<script setup>
import { ref, computed } from 'vue'

const waterPrice = ref(5)
const elecPrice = ref(1)

// 用 ref 包一个数组，里面存多个房间的数据
const rooms = ref([
  { id: 1, name: '101室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
  { id: 2, name: '102室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
  { id: 3, name: '201室', waterUsed: 0, lastWater: 0, elecUsed: 0, lastElec: 0 },
])
// 电差计算
const getElecUsed = (room) => room.elecUsed - room.lastElec
const getWaterUsed = (room) => room.waterUsed - room.lastWater
const getElecPrice = (room) => ((room.elecUsed - room.lastElec) * elecPrice.value).toFixed(2)
const getWaterPrice = (room) => {
  return ((room.waterUsed - room.lastWater) * waterPrice.value).toFixed(2)
}
const sum = (room) =>
  (
    (room.waterUsed - room.lastWater) * waterPrice.value +
    (room.elecUsed - room.lastElec) * elecPrice.value
  ).toFixed(2)
</script>

<template>
  <div style="padding: 40px">
    <p>统一水费单价：{{ waterPrice }} 元/吨</p>

    <el-input-number v-model="waterPrice" :min="0" />
    <p>统一电费单价：{{ elecPrice }} 元/度</p>
    <el-input-number v-model="elecPrice" :min="0" :precision="2" />

    <hr style="margin: 24px 0" />

    <!-- v-for 循环渲染每个房间 -->
    <el-card v-for="room in rooms" :key="room.id" style="margin-bottom: 16px">
      <!-- 房间号 -->
      <p>
        <el-input v-model="room.name" style="width: 120px" />
      </p>
      <el-row :gutter="20">
        <!-- 水表区 -->
        <el-col :span="12">
          <p>
            上期水底表：
            <el-input-number
              v-model="room.lastWater"
              :min="0"
              :controls="false"
              style="width: 100px"
            />
          </p>
          <p>
            本期水表：
            <el-input-number
              v-model="room.waterUsed"
              :min="0"
              :controls="false"
              style="width: 100px"
            />
          </p>

          <p>用水量（吨）：{{ getWaterUsed(room) }}</p>

          <p>应收水费：{{ getWaterPrice(room) }} 元</p>
        </el-col>
        <!-- 电表区 -->
        <el-col :span="12">
          <p>
            上期电底表：
            <el-input-number
              v-model="room.lastElec"
              :min="0"
              :controls="false"
              style="width: 100px"
            />
          </p>
          <p>
            本期电表：
            <el-input-number
              v-model="room.elecUsed"
              :min="0"
              :controls="false"
              style="width: 100px"
            />
          </p>

          <p>用电量（度）：{{ getElecUsed(room) }}</p>
          <p>应收电费：{{ getElecPrice(room) }} 元</p>
        </el-col>
      </el-row>

      <p>
        合计：{{ sum(room) }}
        元
      </p>
    </el-card>
  </div>
</template>
