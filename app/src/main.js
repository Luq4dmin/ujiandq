import '@fontsource/plus-jakarta-sans/latin.css';
import '@fontsource/amiri/arabic.css';
import '@fontsource/amiri/latin.css';
import './style.css';

import { createApp } from 'vue';
import App from './App.vue';
import router from './router';

createApp(App).use(router).mount('#app');
