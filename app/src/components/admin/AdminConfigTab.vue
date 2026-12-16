<script setup>
import {
  BookOpen,
  Timer,
  Link2,
  RotateCcw,
  Save,
  LockKeyhole,
  BookOpenText,
  Info,
  AlertTriangle
} from '@lucide/vue';
import AppSpinner from '../AppSpinner.vue';

const props = defineProps({
  config: { type: Object, required: true },
  dirty: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(['save', 'reset']);

const modes = [
  {
    value: 'practice',
    title: 'Mod Latihan',
    description:
      'Maklum balas dan penerangan jawapan dipaparkan serta-merta selepas setiap soalan. Semakan penuh disediakan di halaman keputusan.',
    icon: BookOpenText,
    activeClass: 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15',
    iconClass: 'bg-emerald-100 text-emerald-700'
  },
  {
    value: 'exam',
    title: 'Mod Peperiksaan',
    description:
      'Jawapan dikunci apabila bergerak ke soalan seterusnya. Kunci jawapan dan penerangan tidak dihantar ke pelayar.',
    icon: LockKeyhole,
    activeClass: 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15',
    iconClass: 'bg-amber-100 text-amber-700'
  }
];

function onSave() {
  emit('save');
}
</script>

<template>
  <form class="space-y-5" novalidate @submit.prevent="onSave">
    <!-- Subject identity -->
    <section class="card p-5 sm:p-6">
      <div class="flex items-start gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
          <BookOpen class="h-5 w-5" />
        </span>
        <div>
          <h2 class="panel-title">Maklumat Subjek</h2>
          <p class="panel-subtitle">Dipaparkan pada skrin log masuk pelajar dan halaman keputusan.</p>
        </div>
      </div>

      <div class="mt-5 grid gap-4 sm:grid-cols-6">
        <div class="sm:col-span-2">
          <label for="cfg-kod" class="label">Kod Subjek</label>
          <input
            id="cfg-kod"
            v-model="config.kod"
            class="input uppercase"
            type="text"
            maxlength="30"
            placeholder="Contoh: DTP2193"
            :disabled="saving"
          />
        </div>
        <div class="sm:col-span-4">
          <label for="cfg-subjek" class="label">Nama Subjek</label>
          <input
            id="cfg-subjek"
            v-model="config.subjek"
            class="input"
            type="text"
            maxlength="120"
            placeholder="Contoh: ULUM HADITH"
            :disabled="saving"
          />
        </div>
        <div class="sm:col-span-6">
          <label for="cfg-semester" class="label">Semester / Sesi</label>
          <input
            id="cfg-semester"
            v-model="config.semester"
            class="input"
            type="text"
            maxlength="120"
            placeholder="Contoh: OKTOBER 2026/MAC 2027"
            :disabled="saving"
          />
        </div>
      </div>
    </section>

    <!-- Timing -->
    <section class="card p-5 sm:p-6">
      <div class="flex items-start gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
          <Timer class="h-5 w-5" />
        </span>
        <div>
          <h2 class="panel-title">Masa &amp; Mod Ujian</h2>
          <p class="panel-subtitle">Tetapan masa berkuat kuasa untuk percubaan baharu dan sambungan percubaan.</p>
        </div>
      </div>

      <div class="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label for="cfg-maxtime" class="label">Had Masa Setiap Soalan (saat)</label>
          <input
            id="cfg-maxtime"
            v-model.number="config.max_time"
            class="input tabular-nums"
            type="number"
            min="10"
            max="3600"
            step="1"
            inputmode="numeric"
            :disabled="saving"
          />
          <p class="mt-1.5 text-xs text-slate-400">Antara 10 hingga 3600 saat. Jika tamat, soalan dikira salah.</p>
        </div>
        <div>
          <label for="cfg-totalmin" class="label">Jumlah Masa Keseluruhan (minit)</label>
          <input
            id="cfg-totalmin"
            v-model.number="config.total_min"
            class="input tabular-nums"
            type="number"
            min="1"
            max="600"
            step="1"
            inputmode="numeric"
            :disabled="saving"
          />
          <p class="mt-1.5 text-xs text-slate-400">Antara 1 hingga 600 minit. Jawapan dihantar automatik apabila tamat.</p>
        </div>
      </div>

      <div v-if="Number(config.max_time) > 0 && Number(config.total_min) > 0" class="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
        <Info class="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <p>
          Pelajar mempunyai <strong class="font-semibold text-slate-700">{{ config.total_min }} minit</strong> untuk
          keseluruhan ujian, dengan had <strong class="font-semibold text-slate-700">{{ config.max_time }} saat</strong>
          bagi setiap soalan.
        </p>
      </div>

      <div class="mt-6">
        <p class="label">Mod Penilaian</p>
        <div class="grid gap-3 sm:grid-cols-2">
          <button
            v-for="item in modes"
            :key="item.value"
            type="button"
            class="flex items-start gap-3 rounded-2xl border p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-60"
            :class="config.mode === item.value ? item.activeClass : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'"
            :disabled="saving"
            :aria-pressed="config.mode === item.value"
            @click="config.mode = item.value"
          >
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" :class="item.iconClass">
              <component :is="item.icon" class="h-4 w-4" />
            </span>
            <span class="min-w-0">
              <span class="flex items-center gap-2 text-sm font-bold text-slate-900">
                {{ item.title }}
                <span
                  v-if="config.mode === item.value"
                  class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-current"
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-white"></span>
                </span>
              </span>
              <span class="mt-1 block text-xs leading-relaxed text-slate-500">{{ item.description }}</span>
            </span>
          </button>
        </div>
        <div
          v-if="config.mode === 'exam'"
          class="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
        >
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Mod peperiksaan sesuai untuk penilaian sebenar. Pelajar tidak akan melihat jawapan betul atau penerangan
            selepas menghantar.
          </p>
        </div>
      </div>
    </section>

    <!-- Links -->
    <section class="card p-5 sm:p-6">
      <div class="flex items-start gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-100">
          <Link2 class="h-5 w-5" />
        </span>
        <div>
          <h2 class="panel-title">Pautan Luaran</h2>
          <p class="panel-subtitle">Pautan akaun disimpan dalam tab Config dan boleh dikemas kini bila-bila masa.</p>
        </div>
      </div>

      <div class="mt-5 space-y-4">
        <div>
          <label for="cfg-gdrive" class="label">Pautan Google Drive Pensyarah</label>
          <input
            id="cfg-gdrive"
            v-model="config.link_gdrive"
            class="input"
            type="url"
            maxlength="500"
            placeholder="https://drive.google.com/..."
            :disabled="saving"
          />
          <p class="mt-1.5 text-xs text-slate-400">Dipaparkan pada halaman keputusan untuk muat naik skrip jawapan PDF.</p>
        </div>
        <div>
          <label for="cfg-sheets" class="label">Pautan Backend (Apps Script /exec)</label>
          <input
            id="cfg-sheets"
            v-model="config.link_sheets"
            class="input"
            type="url"
            maxlength="500"
            placeholder="https://script.google.com/macros/s/.../exec"
            :disabled="saving"
          />
          <p class="mt-1.5 text-xs text-slate-400">
            Direkodkan sebagai rujukan dalam Config. Alamat API sebenar ditetapkan semasa build aplikasi.
          </p>
        </div>
      </div>
    </section>

    <!-- Action bar -->
    <div class="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/5 backdrop-blur sm:px-5">
      <p class="flex items-center gap-2 text-xs font-medium" :class="dirty ? 'text-amber-700' : 'text-slate-400'">
        <span class="h-2 w-2 rounded-full" :class="dirty ? 'bg-amber-500' : 'bg-emerald-500'"></span>
        {{ dirty ? 'Perubahan belum disimpan' : 'Semua perubahan telah disimpan' }}
      </p>
      <div class="flex items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="!dirty || saving" @click="emit('reset')">
          <RotateCcw class="h-4 w-4" />
          Set Semula
        </button>
        <button type="submit" class="btn-primary" :disabled="!dirty || saving">
          <template v-if="saving">
            <AppSpinner size="h-4 w-4" />
            Menyimpan...
          </template>
          <template v-else>
            <Save class="h-4 w-4" />
            Simpan Config
          </template>
        </button>
      </div>
    </div>
  </form>
</template>
