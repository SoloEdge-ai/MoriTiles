import { FolderOpen, Plus, Unlink } from 'lucide-react'
import type { Translate } from '../ui/primitives'
import type { useAlbum } from './use-album'

export function PhotoSources({
  source,
  t,
  compact = false,
}: {
  source: ReturnType<typeof useAlbum>
  t: Translate
  compact?: boolean
}) {
  const { album, busy, add, chooseFolder, detach } = source
  return (
    <div className="photo-sources">
      {!album?.folder && (
        <button type="button" className="primary" data-photo-add="" disabled={busy || !album} onClick={add}>
          <Plus />
          {t('Add photos', '添加图片')}
        </button>
      )}
      {album?.folder && !compact && (
        <button type="button" data-photo-detach="" disabled={busy} onClick={detach}>
          <Unlink />
          {t('Disconnect folder', '断开同步')}
        </button>
      )}
      <button
        type="button"
        className={album?.folder ? 'primary' : 'photo-source-folder'}
        data-photo-folder=""
        disabled={busy || !album}
        onClick={chooseFolder}
      >
        <FolderOpen />
        {album?.folder ? t('Change folder', '更换文件夹') : t('Choose folder', '选择文件夹')}
      </button>
    </div>
  )
}
