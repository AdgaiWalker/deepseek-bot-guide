import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';

export default {
  guide: [
    {
      type: 'category',
      label: '手册说明',
      items: ['handbook'],
    },
    {
      type: 'category',
      label: '入门',
      items: ['first-task', 'install'],
    },
    {
      type: 'category',
      label: '学徒',
      items: ['apprentice'],
    },
    {
      type: 'category',
      label: '高手',
      items: ['advanced', 'review-bot'],
    },
  ],
} satisfies SidebarsConfig;
