import { INBOX, type Project, type Status, type Todo } from '../model'
import type { Translate } from '../ui/primitives'

export const projectName = (p: Project, t: Translate) => (p.id === INBOX ? t('Inbox', '收件箱') : p.title)

export const stageLabels = (t: Translate): Record<Status, string> => ({
  todo: t('To do', '待办'),
  doing: t('In progress', '进行中'),
  waiting: t('Waiting', '等待中'),
  done: t('Done', '已完成'),
  canceled: t('Canceled', '已取消'),
})

export const ownerLabels = (t: Translate) => ({
  me: t('Me', '我'),
  agent: t('Agent', 'AI'),
  other: t('Someone else', '其他人'),
})

export function taskHint(item: Todo, t: Translate) {
  if (item.status === 'done') return ''
  if (item.status === 'canceled') return t('Canceled', '已取消')
  const owner = item.owner && item.owner !== 'me' && ownerLabels(t)[item.owner]
  if (item.status === 'waiting') {
    return [item.followUp && t('Follow up ', '跟进 ') + item.followUp, item.waitingFor || owner]
      .filter(Boolean)
      .join(' · ')
  }
  return [
    owner || (item.status === 'doing' && item.review && t('Ready for my review', '待我验收')),
    item.nextAction,
  ]
    .filter(Boolean)
    .join(' · ')
}
