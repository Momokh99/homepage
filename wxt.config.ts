import { defineConfig } from 'wxt'

export default defineConfig({
  manifest: ({ browser }) => ({
    name: 'Homepage',
    description: 'A customizable new tab page built from widgets.',
    action: { default_title: 'Customize homepage' },
    permissions: ['storage', 'activeTab'],
    icons: {
      16: '/icons/icon16.png',
      48: '/icons/icon48.png',
      128: '/icons/icon128.png',
    },
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: '{f46ca543-45e7-4920-9226-fdf2d35fbe06}',
          strict_min_version: '109.0',
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
})