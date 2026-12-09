/** Enrolled remote-host inventory for Remote connection settings. */
import { useId, type ReactNode } from 'react'
import { Button, IconRefreshOutlineRegular, StateDot, Tag, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteConnectionExtensionProps } from '@deepseek-ai/dsh-client-remote-connection/client'
import type { RemoteHostsController, RemoteHostsSnapshot, RemoteHostsSource, RemoteHostView } from './remoteHostsController.ts'
import css from './RemoteHostsSection.module.css'

/** Values supplied by the plugin registration in addition to the owning settings page. */
export interface RemoteHostsInjected {
  hooks: { remoteHosts: RemoteHostsSource }
  refresh: RemoteHostsController['refresh']
}

/** Remote connection owner props, inventory state, actions, and localized copy. */
export type RemoteHostsSectionProps = RemoteConnectionExtensionProps &
  InjectFace<RemoteHostsInjected> & PropsLocale<'remoteHosts'>

const STATE_DOTS: Record<RemoteHostView['state'], StateDotState> = {
  online: 'done',
  offline: 'idle',
  revoked: 'error',
}

/**
 * Render enrolled machines and their current hub state.
 * @param props - Settings owner values, inventory injection, and localized copy.
 * @returns Remote-host settings section.
 */
export function RemoteHostsSection({ t, useRemoteHosts, refresh }: RemoteHostsSectionProps) {
  const snapshot: RemoteHostsSnapshot = useRemoteHosts((state: RemoteHostsSnapshot) => state)
  const titleId = useId()
  const counts = snapshot.hosts.reduce((result, host) => {
    result[host.state] += 1
    return result
  }, { online: 0, offline: 0, revoked: 0 })
  const initialLoading = snapshot.status === 'idle' || snapshot.status === 'loading'
  const activeHosts = snapshot.hosts.filter(host => host.state !== 'revoked')
  const revokedHosts = snapshot.hosts.filter(host => host.state === 'revoked')
  const timestampFormatter = new Intl.DateTimeFormat(t('time.locale'), {
    dateStyle: 'short',
    timeStyle: 'medium',
  })

  return <section className={css.section} aria-labelledby={titleId} aria-busy={snapshot.refreshing || undefined}>
    <header className={css.header}>
      <div className={css.heading}>
        <h2 id={titleId} className={css.title}>{t('title')}</h2>
        <p className={css.description}>{t('description')}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        icon={<IconRefreshOutlineRegular size={16} />}
        disabled={snapshot.refreshing}
        onClick={() => { void refresh() }}
      >{t(snapshot.refreshing ? 'refreshing' : 'refresh')}</Button>
    </header>

    {!initialLoading && snapshot.hosts.length > 0 && <p className={css.summary} role="status">
      {t('summary', counts)}
    </p>}

    {snapshot.error !== undefined && <div className={css.error} role="alert">
      <span>{t(snapshot.hosts.length === 0 ? 'loadFailed' : 'staleFailed')}</span>
      <Button variant="outline" size="sm" disabled={snapshot.refreshing} onClick={() => { void refresh() }}>
        {t('refresh')}
      </Button>
    </div>}

    {initialLoading
      ? <SkeletonList />
      : snapshot.hosts.length === 0
        ? snapshot.status === 'error' ? null : <div className={css.empty}>{t('empty')}</div>
        : <>
            {activeHosts.length > 0 && <div className={css.hosts}>
              {activeHosts.map(host => <HostCard key={host.id} host={host} t={t} timestampFormatter={timestampFormatter} />)}
            </div>}
            {revokedHosts.length > 0 && <details className={css.revokedGroup} open={activeHosts.length === 0 || undefined}>
              <summary>{t('revokedHosts', { count: revokedHosts.length })}</summary>
              <div className={css.hosts}>
                {revokedHosts.map(host => <HostCard key={host.id} host={host} t={t} timestampFormatter={timestampFormatter} />)}
              </div>
            </details>}
          </>}
  </section>
}

function HostCard({ host, t, timestampFormatter }: {
  host: RemoteHostView
  t: RemoteHostsSectionProps['t']
  timestampFormatter: Intl.DateTimeFormat
}) {
  const stateLabel = t(host.state)
  return <article className={css.card} data-state={host.state}>
    <header className={css.cardHeader}>
      <div className={css.identity}>
        <StateDot state={STATE_DOTS[host.state]} size={10} />
        <div className={css.identityText}>
          <h3 className={css.hostLabel}>{host.label}</h3>
          <span className={css.hostState}>{stateLabel}</span>
        </div>
      </div>
      <span className={css.generation} title={t('generation')}><Tag tone="neutral">#{host.generation}</Tag></span>
    </header>
    <p className={css.hostSummary}>{host.hostname} · {host.os}/{host.arch}</p>
    <dl className={css.details}>
      <Detail label={t('address')} value={host.remoteAddress ?? t('never')} />
      <Detail label={t('heartbeat')} value={<Timestamp value={host.lastHeartbeatAt} empty={t('never')} formatter={timestampFormatter} />} />
    </dl>
    <details className={css.technicalDetails}>
      <summary>{t('technicalDetails')}</summary>
      <dl className={css.details}>
        <Detail label={t('deviceId')} value={<code>{host.id}</code>} />
      </dl>
      <div className={css.capabilities}>
        <span className={css.capabilitiesLabel}>{t('capabilities')}</span>
        <div className={css.tags}>
          {host.capabilities.length === 0
            ? <span className={css.muted}>{t('none')}</span>
            : host.capabilities.map(capability => <Tag key={capability} tone="neutral" className={css.tag}>{capability}</Tag>)}
        </div>
      </div>
    </details>
  </article>
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return <>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </>
}

function Timestamp({ value, empty, formatter }: { value?: string; empty: string; formatter: Intl.DateTimeFormat }) {
  if (value === undefined) return <>{empty}</>
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return <>{empty}</>
  const formatted = formatter.format(date)
  return <time dateTime={value} title={formatted}>{formatted}</time>
}

function SkeletonList() {
  return <div className={css.hosts} role="status" aria-live="polite">
    {[0, 1].map(index => <div key={index} className={`${css.card} ${css.skeleton}`} aria-hidden="true">
      <div className={css.skeletonTitle} />
      <div className={css.skeletonLine} />
      <div className={css.skeletonLine} />
      <div className={css.skeletonShort} />
    </div>)}
  </div>
}
