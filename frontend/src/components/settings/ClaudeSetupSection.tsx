import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Download, RotateCcw, Terminal, Trash2, Plug } from 'lucide-react';
import { Badge, Button, Card, CopyButton, InfoTip, Spinner, type BadgeVariant } from '../ui';
import { claudeSetupApi, type ClaudeSetupStatus, type SkillState } from '../../api/claudeSetup';

// 설정 › 시스템 › Claude Code 연동 (시안 docs/mockups/claude-setup.html).
// 권장 = 스킬 + CLI (Claude Code 는 셸이 있어 도구 목록을 대화마다 싣지 않는다), 차선 = MCP (셸 없는 클라이언트용).
// 모든 동작은 이 PC 의 사용자 프로필(~/.claude, 사용자 PATH)만 바꾼다. Local 모드에서만 그린다.

type ActionKey = 'skill' | 'skillRemove' | 'cli' | 'cliRemove' | 'mcp' | 'mcpRemove';

const SKILL_BADGE: Record<SkillState, BadgeVariant> = {
  Installed: 'success',
  Outdated: 'warning',
  NotInstalled: 'neutral',
  NotBundled: 'danger',
};

export function ClaudeSetupSection() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<ClaudeSetupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ActionKey | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      setStatus(await claudeSetupApi.status());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const run = async (key: ActionKey, call: () => Promise<ClaudeSetupStatus>, done: string) => {
    setBusy(key);
    try {
      setStatus(await call());
      toast.success(done);
    } catch {
      // 실패 메시지는 client.ts 가 토스트로 띄운다.
    } finally {
      setBusy(null);
    }
  };

  if (failed && !status) return null; // 서버 모드 등 — 엔드포인트가 없으면 섹션을 숨긴다.

  return (
    <Card padding="spacious">
      <div className="mb-4 flex items-center gap-1.5">
        <h2 className="h-card flex items-center gap-1.5">
          {t('settings:claude.title')}
          <InfoTip content={t('settings:claude.help')} wide />
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => void refresh()}
          disabled={refreshing}
          leadingIcon={refreshing ? <Spinner size="sm" /> : <RotateCcw size={13} />}
        >
          {t('settings:claude.recheck')}
        </Button>
      </div>

      {!status ? (
        <div className="py-6 flex justify-center"><Spinner /></div>
      ) : (
        <div className="space-y-5" data-testid="claude-setup">
          {!status.claudePath && (
            <p className="text-sm text-secondary">{t('settings:claude.noClaude')}</p>
          )}

          {/* ① 권장 — 스킬 + CLI */}
          <Group
            title={t('settings:claude.recommendedTitle')}
            badge={<Badge variant="accent">{t('settings:claude.recommended')}</Badge>}
            help={t('settings:claude.recommendedHelp')}
            testId="claude-group-recommended"
          >
            <Row
              label={t('settings:claude.cliLabel')}
              help={status.packaged ? t('settings:claude.cliHelpStore') : t('settings:claude.cliHelp')}
              state={
                status.cliReady
                  ? <Badge variant="success">{t('settings:claude.cliReady')}</Badge>
                  : status.cliExe
                    ? <Badge variant="warning">{t('settings:claude.cliNotReady')}</Badge>
                    : <Badge variant="neutral">{t('settings:claude.cliMissing')}</Badge>
              }
            >
              {!status.packaged && status.cliExe && !status.cliReady && (
                <Button
                  variant="primary" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'cli' ? <Spinner size="sm" /> : <Terminal size={13} />}
                  onClick={() => run('cli', claudeSetupApi.addCliPath, t('settings:claude.cliAdded'))}
                >
                  {t('settings:claude.cliAdd')}
                </Button>
              )}
              {!status.packaged && status.cliReady && (
                <Button
                  variant="ghost" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'cliRemove' ? <Spinner size="sm" /> : <Trash2 size={13} />}
                  onClick={() => run('cliRemove', claudeSetupApi.removeCliPath, t('settings:claude.cliRemoved'))}
                >
                  {t('settings:claude.cliRemove')}
                </Button>
              )}
            </Row>

            <Row
              label={t('settings:claude.skillLabel')}
              help={t('settings:claude.skillHelp', { path: status.skillTarget })}
              state={<Badge variant={SKILL_BADGE[status.skill]}>{t(`settings:claude.skillState.${status.skill}`)}</Badge>}
            >
              {status.skill !== 'NotBundled' && status.skill !== 'Installed' && (
                <Button
                  variant="primary" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'skill' ? <Spinner size="sm" /> : <Download size={13} />}
                  onClick={() => run('skill', claudeSetupApi.installSkill, t('settings:claude.skillInstalled'))}
                >
                  {status.skill === 'Outdated' ? t('settings:claude.skillUpdate') : t('settings:claude.skillInstall')}
                </Button>
              )}
              {(status.skill === 'Installed' || status.skill === 'Outdated') && (
                <Button
                  variant="ghost" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'skillRemove' ? <Spinner size="sm" /> : <Trash2 size={13} />}
                  onClick={() => run('skillRemove', claudeSetupApi.uninstallSkill, t('settings:claude.skillRemoved'))}
                >
                  {t('settings:claude.skillRemove')}
                </Button>
              )}
            </Row>
          </Group>

          {/* ② 차선 — MCP */}
          <Group
            title={t('settings:claude.mcpTitle')}
            badge={<Badge variant="neutral">{t('settings:claude.alternative')}</Badge>}
            help={t('settings:claude.mcpHelp')}
            testId="claude-group-mcp"
          >
            <Row
              label={t('settings:claude.mcpCodeLabel')}
              help={t('settings:claude.mcpCodeHelp')}
              state={
                !status.mcpKnown
                  ? <Badge variant="neutral">{t('settings:claude.mcpUnknown')}</Badge>
                  : status.mcpRegistered
                    ? <Badge variant="success">{t('settings:claude.mcpRegistered')}</Badge>
                    : <Badge variant="neutral">{t('settings:claude.mcpNotRegistered')}</Badge>
              }
            >
              {status.mcpCommand && status.claudePath && (
                <Button
                  variant="secondary" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'mcp' ? <Spinner size="sm" /> : <Plug size={13} />}
                  onClick={() => run('mcp', claudeSetupApi.registerMcp, t('settings:claude.mcpDone'))}
                >
                  {status.mcpRegistered ? t('settings:claude.mcpReregister') : t('settings:claude.mcpRegister')}
                </Button>
              )}
              {status.mcpRegistered && status.claudePath && (
                <Button
                  variant="ghost" size="sm"
                  disabled={busy !== null}
                  leadingIcon={busy === 'mcpRemove' ? <Spinner size="sm" /> : <Trash2 size={13} />}
                  onClick={() => run('mcpRemove', claudeSetupApi.unregisterMcp, t('settings:claude.mcpRemoved'))}
                >
                  {t('settings:claude.mcpUnregister')}
                </Button>
              )}
            </Row>

            {status.desktopSnippet && (
              <Row
                label={t('settings:claude.desktopLabel')}
                help={t('settings:claude.desktopHelp')}
                state={<code className="text-xs text-muted truncate max-w-[16rem]" title={status.mcpCommand ?? ''}>{status.mcpCommand}</code>}
              >
                <CopyButton value={status.desktopSnippet} title={t('settings:claude.desktopCopy')} />
              </Row>
            )}
          </Group>

          <p className="text-xs text-muted">{t('settings:claude.restartNote')}</p>
        </div>
      )}
    </Card>
  );
}

function Group({ title, badge, help, testId, children }: { title: string; badge: ReactNode; help: string; testId: string; children: ReactNode }) {
  return (
    <section className="rounded-md border border-default p-4 space-y-3" data-testid={testId}>
      <h3 className="text-sm font-semibold flex items-center gap-1.5">
        {title}
        {badge}
        <InfoTip content={help} wide />
      </h3>
      <div className="divide-y divide-[var(--border-default)]">{children}</div>
    </section>
  );
}

function Row({ label, help, state, children }: { label: string; help: string; state: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
      <span className="text-sm flex items-center gap-1.5 min-w-[9rem]">
        {label}
        <InfoTip content={help} wide />
      </span>
      {state}
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}
