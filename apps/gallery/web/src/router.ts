import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  type RouteRecordRaw,
  type RouterHistory,
} from 'vue-router';

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/HomeView.vue'),
  },
  {
    path: '/a/:id',
    name: 'detail',
    component: () => import('@/views/DetailView.vue'),
  },
  {
    path: '/a/:id/edit',
    name: 'edit',
    component: () => import('@/views/EditView.vue'),
  },
  {
    path: '/publish',
    name: 'publish',
    component: () => import('@/views/PublishView.vue'),
  },
  {
    path: '/me',
    name: 'me',
    component: () => import('@/views/MeView.vue'),
  },
  {
    path: '/admin',
    name: 'admin',
    component: () => import('@/views/AdminView.vue'),
  },
  {
    path: '/terms',
    name: 'terms',
    meta: { titleKey: 'terms.title' },
    component: () => import('@/views/TermsView.vue'),
  },
  {
    path: '/privacy',
    name: 'privacy',
    meta: { titleKey: 'privacy.title' },
    component: () => import('@/views/PrivacyView.vue'),
  },
  {
    path: '/rules',
    redirect: '/terms',
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
  },
];

export function createGalleryRouter(
  history: RouterHistory = typeof window !== 'undefined' ? createWebHistory() : createMemoryHistory(),
) {
  return createRouter({
    history,
    scrollBehavior(to, _from, savedPosition) {
      if (savedPosition) return savedPosition;
      if (to.hash) return { el: to.hash };
      return { top: 0 };
    },
    routes,
  });
}

export const router = createGalleryRouter();
