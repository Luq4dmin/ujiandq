import { createRouter, createWebHashHistory } from 'vue-router';
import QuizView from './views/QuizView.vue';
import AdminView from './views/AdminView.vue';

const routes = [
  {
    path: '/',
    name: 'quiz',
    component: QuizView,
    meta: { title: 'Ujian DTP — Ulum Quran' }
  },
  {
    path: '/admin',
    name: 'admin',
    component: AdminView,
    meta: { title: 'Panel Pentadbir — Ujian DTP' }
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior() {
    return { top: 0 };
  }
});

export default router;
