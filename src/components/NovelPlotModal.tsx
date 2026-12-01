import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ClipboardCopy,
  FilePlus2,
  GitFork,
  Plus,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  Locale,
  NovelCharacter,
  NovelConvertTarget,
  NovelPlotAct,
  NovelPlotCard,
  NovelPlotStatus,
  NovelProjectData,
  NovelRelationship,
  NovelTypesetOptions,
  ThemeId,
} from '../types';
import {
  buildCharacterSpeechPrompt,
  computeManuscriptMetrics,
  convertNovelForPlatform,
  createDefaultNovelProjectData,
  DEFAULT_NOVEL_TYPESET_OPTIONS,
  formatCharactersToMarkdown,
  formatNovelTypesetting,
  formatPlotCardsToMarkdown,
  generateCharacterMermaidDiagram,
  loadNovelProjectData,
  saveNovelProjectData,
} from '../utils/novelTools';
import { writeClipboardText } from '../utils/platform';

export type NovelStudioTab = 'plot' | 'characters' | 'convert';

interface NovelPlotModalProps {
  open: boolean;
  initialTab?: NovelStudioTab;
  locale: Locale;
  theme: ThemeId;
  workspaceRoot: string | null;
  currentMarkdown: string;
  onClose: () => void;
  onInsertMarkdown: (text: string) => void;
  onReplaceMarkdown: (nextMarkdown: string) => void;
  onOpenInNewTab: (title: string, content: string) => void;
  onNotify: (msg: string) => void;
}

export const NovelPlotModal: React.FC<NovelPlotModalProps> = ({
  open,
  initialTab = 'plot',
  locale,
  theme,
  workspaceRoot,
  currentMarkdown,
  onClose,
  onInsertMarkdown,
  onReplaceMarkdown,
  onOpenInNewTab,
  onNotify,
}) => {
  const ja = locale === 'ja';
  const [tab, setTab] = useState<NovelStudioTab>(initialTab);
  const [project, setProject] = useState<NovelProjectData>(() =>
    createDefaultNovelProjectData(locale)
  );
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<string | null>(null);
  const [diagramDir, setDiagramDir] = useState<'LR' | 'TD'>('LR');
  const [mermaidSvg, setMermaidSvg] = useState<string>('');
  const [showMermaidCode, setShowMermaidCode] = useState(false);

  // Typesetting & site conversion states
  const [typesetOpts, setTypesetOpts] = useState<NovelTypesetOptions>(
    DEFAULT_NOVEL_TYPESET_OPTIONS
  );
  const [convertTarget, setConvertTarget] = useState<NovelConvertTarget>('narou');
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const key = workspaceRoot || '__global__';
    let cancelled = false;
    void loadNovelProjectData(workspaceRoot, locale).then((loaded) => {
      if (cancelled) return;
      setProject(loaded);
      setLoadedKey(key);
      setSelectedCardId((prev) =>
        loaded.plotCards.some((c) => c.id === prev) ? prev : (loaded.plotCards[0]?.id ?? null)
      );
      setSelectedCharId((prev) =>
        loaded.characters.some((c) => c.id === prev) ? prev : (loaded.characters[0]?.id ?? null)
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceRoot, locale]);

  // Auto-save whenever project changes after initial load
  useEffect(() => {
    if (!open || !loadedKey) return;
    const timer = window.setTimeout(() => {
      void saveNovelProjectData(workspaceRoot, project);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [open, loadedKey, workspaceRoot, project]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const mermaidCode = useMemo(
    () => generateCharacterMermaidDiagram(project.characters, project.relationships, diagramDir),
    [project.characters, project.relationships, diagramDir]
  );

  // Render live Mermaid SVG for character relationship chart
  useEffect(() => {
    if (!open || tab !== 'characters') return;
    let cancelled = false;
    void (async () => {
      try {
        const mermaidMod = await import('mermaid');
        const mermaid = mermaidMod.default;
        const isDark = theme === 'dark' || theme === 'midnight';
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: isDark ? 'dark' : 'default',
        });
        const renderId = `novel-rel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const { svg } = await mermaid.render(renderId, mermaidCode);
        if (!cancelled) setMermaidSvg(svg);
      } catch {
        if (!cancelled) setMermaidSvg('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tab, mermaidCode, theme]);

  const typesetPreview = useMemo(
    () => formatNovelTypesetting(currentMarkdown, typesetOpts),
    [currentMarkdown, typesetOpts]
  );

  const convertedOutput = useMemo(
    () => convertNovelForPlatform(currentMarkdown, convertTarget),
    [currentMarkdown, convertTarget]
  );

  const currentManuscriptStats = useMemo(
    () => computeManuscriptMetrics(currentMarkdown),
    [currentMarkdown]
  );

  const totalPlotTargetChars = useMemo(
    () => project.plotCards.reduce((sum, c) => sum + (Number(c.targetChars) || 0), 0),
    [project.plotCards]
  );

  if (!open) return null;

  const activeCard =
    project.plotCards.find((c) => c.id === selectedCardId) ?? project.plotCards[0] ?? null;
  const activeChar =
    project.characters.find((c) => c.id === selectedCharId) ?? project.characters[0] ?? null;

  const updateCard = (id: string, patch: Partial<NovelPlotCard>) => {
    setProject((prev) => ({
      ...prev,
      plotCards: prev.plotCards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const addPlotCard = () => {
    const newCard: NovelPlotCard = {
      id: `plot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: ja ? `新規シーン ${project.plotCards.length + 1}` : `Scene ${project.plotCards.length + 1}`,
      act: 'scene',
      status: 'idea',
      pov: '',
      setting: '',
      targetChars: 4000,
      summary: '',
      notes: '',
    };
    setProject((prev) => ({ ...prev, plotCards: [...prev.plotCards, newCard] }));
    setSelectedCardId(newCard.id);
  };

  const movePlotCard = (id: string, delta: -1 | 1) => {
    setProject((prev) => {
      const idx = prev.plotCards.findIndex((c) => c.id === id);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.plotCards.length) return prev;
      const list = [...prev.plotCards];
      const [moved] = list.splice(idx, 1);
      list.splice(nextIdx, 0, moved);
      return { ...prev, plotCards: list };
    });
  };

  const deletePlotCard = (id: string) => {
    setProject((prev) => {
      const next = prev.plotCards.filter((c) => c.id !== id);
      if (selectedCardId === id) {
        setSelectedCardId(next[0]?.id ?? null);
      }
      return { ...prev, plotCards: next };
    });
  };

  const updateCharacter = (id: string, patch: Partial<NovelCharacter>) => {
    setProject((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const addCharacter = () => {
    const newChar: NovelCharacter = {
      id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: ja ? `登場人物 ${project.characters.length + 1}` : `Character ${project.characters.length + 1}`,
      reading: '',
      role: '',
      ageOrAffiliation: '',
      firstPerson: ja ? '私' : 'I',
      secondPerson: ja ? 'あなた' : 'you',
      speechStyle: '',
      personality: '',
      goalOrSecret: '',
      notes: '',
    };
    setProject((prev) => ({ ...prev, characters: [...prev.characters, newChar] }));
    setSelectedCharId(newChar.id);
  };

  const deleteCharacter = (id: string) => {
    setProject((prev) => {
      const nextChars = prev.characters.filter((c) => c.id !== id);
      const nextRels = prev.relationships.filter((r) => r.fromId !== id && r.toId !== id);
      if (selectedCharId === id) {
        setSelectedCharId(nextChars[0]?.id ?? null);
      }
      return { ...prev, characters: nextChars, relationships: nextRels };
    });
  };

  const addRelationship = () => {
    if (project.characters.length < 2) return;
    const fromId = activeChar?.id || project.characters[0].id;
    const toId =
      project.characters.find((c) => c.id !== fromId)?.id || project.characters[0].id;
    const rel: NovelRelationship = {
      id: `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fromId,
      toId,
      label: ja ? '関係' : 'Relation',
      bidirectional: false,
      style: 'solid',
    };
    setProject((prev) => ({ ...prev, relationships: [...prev.relationships, rel] }));
  };

  const updateRelationship = (id: string, patch: Partial<NovelRelationship>) => {
    setProject((prev) => ({
      ...prev,
      relationships: prev.relationships.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  const deleteRelationship = (id: string) => {
    setProject((prev) => ({
      ...prev,
      relationships: prev.relationships.filter((r) => r.id !== id),
    }));
  };

  const triggerCopied = (key: string, msg: string) => {
    setCopiedFlag(key);
    onNotify(msg);
    window.setTimeout(() => setCopiedFlag((prev) => (prev === key ? null : prev)), 1600);
  };

  const actBadgeLabel = (act: NovelPlotAct): string => {
    if (ja) {
      return act === 'ki' ? '起' : act === 'sho' ? '承' : act === 'ten' ? '転' : act === 'ketsu' ? '結' : '章';
    }
    return act.toUpperCase();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="citation-modal novel-studio-modal"
        role="dialog"
        aria-modal="true"
        aria-label={ja ? '小説執筆スタジオ' : 'Novel Writing Studio'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="encoding-modal-header">
          <div className="encoding-modal-title">
            <BookOpen size={16} />
            <h3>
              {ja
                ? '小説執筆スタジオ（プロット・人物相関図・組版＆変換）'
                : 'Novel Studio (Plot, Characters & Site Formatter)'}
            </h3>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={ja ? '閉じる' : 'Close'}
          >
            <X size={16} />
          </button>
        </div>

        <div className="citation-tabs">
          <button
            type="button"
            className={`citation-tab ${tab === 'plot' ? 'is-active' : ''}`}
            onClick={() => setTab('plot')}
          >
            <BookOpen size={13} />
            <span>{ja ? 'プロットカード（起承転結）' : 'Plot Cards'}</span>
          </button>
          <button
            type="button"
            className={`citation-tab ${tab === 'characters' ? 'is-active' : ''}`}
            onClick={() => setTab('characters')}
          >
            <Users size={13} />
            <span>{ja ? '登場人物・相関図' : 'Characters & Diagram'}</span>
          </button>
          <button
            type="button"
            className={`citation-tab ${tab === 'convert' ? 'is-active' : ''}`}
            onClick={() => setTab('convert')}
          >
            <Wand2 size={13} />
            <span>{ja ? '組版整形・投稿サイト変換' : 'Typesetting & Site Export'}</span>
          </button>
        </div>

        <div className="citation-modal-body novel-studio-body">
          {tab === 'plot' && (
            <div className="novel-studio-pane">
              <div className="novel-meta-bar">
                <input
                  type="text"
                  className="text-input"
                  placeholder={ja ? '作品タイトル（任意）' : 'Work Title (Optional)'}
                  value={project.title}
                  onChange={(e) => setProject((p) => ({ ...p, title: e.target.value }))}
                />
                <input
                  type="text"
                  className="text-input"
                  placeholder={
                    ja
                      ? 'ログライン・一行あらすじ（例：記憶を失った時計職人が…）'
                      : 'Logline / Premise'
                  }
                  value={project.logline}
                  onChange={(e) => setProject((p) => ({ ...p, logline: e.target.value }))}
                />
              </div>

              <div className="novel-split-grid">
                <div className="novel-sidebar-list">
                  <div className="novel-list-head">
                    <span>
                      {ja
                        ? `カード一覧（計 ${totalPlotTargetChars.toLocaleString()}字 / 約${Math.ceil(totalPlotTargetChars / 400)}枚）`
                        : `Cards (${totalPlotTargetChars.toLocaleString()} chars)`}
                    </span>
                    <button type="button" className="mini-pill-btn" onClick={addPlotCard}>
                      <Plus size={12} />
                      <span>{ja ? '追加' : 'Add'}</span>
                    </button>
                  </div>
                  <div className="novel-card-items">
                    {project.plotCards.map((card, idx) => (
                      <div
                        key={card.id}
                        className={`novel-list-item ${activeCard?.id === card.id ? 'is-active' : ''}`}
                        onClick={() => setSelectedCardId(card.id)}
                      >
                        <span className={`novel-act-badge is-${card.act}`}>
                          {actBadgeLabel(card.act)}
                        </span>
                        <span className="novel-list-item-title">
                          {card.title || (ja ? '無題' : 'Untitled')}
                        </span>
                        <div className="novel-list-item-actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="icon-btn sm"
                            disabled={idx === 0}
                            onClick={() => movePlotCard(card.id, -1)}
                            title={ja ? '上へ移動' : 'Move up'}
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn sm"
                            disabled={idx === project.plotCards.length - 1}
                            onClick={() => movePlotCard(card.id, 1)}
                            title={ja ? '下へ移動' : 'Move down'}
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn sm"
                            onClick={() => deletePlotCard(card.id)}
                            title={ja ? '削除' : 'Delete'}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="novel-detail-editor">
                  {activeCard ? (
                    <>
                      <div className="novel-form-row-2">
                        <div className="field-row">
                          <label>{ja ? '章・シーン見出し' : 'Scene Title'}</label>
                          <input
                            type="text"
                            className="text-input"
                            value={activeCard.title}
                            onChange={(e) => updateCard(activeCard.id, { title: e.target.value })}
                          />
                        </div>
                        <div className="novel-form-row-2">
                          <div className="field-row">
                            <label>{ja ? '構成区分' : 'Act'}</label>
                            <select
                              className="select-input"
                              value={activeCard.act}
                              onChange={(e) =>
                                updateCard(activeCard.id, { act: e.target.value as NovelPlotAct })
                              }
                            >
                              <option value="ki">{ja ? '起（発端）' : 'Setup (Ki)'}</option>
                              <option value="sho">{ja ? '承（展開）' : 'Development (Sho)'}</option>
                              <option value="ten">{ja ? '転（転換・山場）' : 'Twist (Ten)'}</option>
                              <option value="ketsu">{ja ? '結（結末）' : 'Resolution (Ketsu)'}</option>
                              <option value="scene">{ja ? '章・自由シーン' : 'Chapter / Scene'}</option>
                            </select>
                          </div>
                          <div className="field-row">
                            <label>{ja ? '進捗' : 'Status'}</label>
                            <select
                              className="select-input"
                              value={activeCard.status}
                              onChange={(e) =>
                                updateCard(activeCard.id, {
                                  status: e.target.value as NovelPlotStatus,
                                })
                              }
                            >
                              <option value="idea">{ja ? '構想中' : 'Idea'}</option>
                              <option value="drafting">{ja ? '執筆中' : 'Drafting'}</option>
                              <option value="revising">{ja ? '推敲中' : 'Revising'}</option>
                              <option value="done">{ja ? '完了' : 'Done'}</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="novel-form-row-3">
                        <div className="field-row">
                          <label>{ja ? '視点人物（POV）' : 'POV Character'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：主人公（一人称）' : 'e.g. Protagonist'}
                            value={activeCard.pov}
                            onChange={(e) => updateCard(activeCard.id, { pov: e.target.value })}
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? '舞台・時間帯' : 'Setting / Time'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：旧市街の時計塔・夕暮れ' : 'e.g. Clocktower at dusk'}
                            value={activeCard.setting}
                            onChange={(e) => updateCard(activeCard.id, { setting: e.target.value })}
                          />
                        </div>
                        <div className="field-row">
                          <label>
                            {ja
                              ? `目標文字数（約${Math.ceil((activeCard.targetChars || 0) / 400)}枚）`
                              : 'Target Chars'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={400}
                            className="text-input"
                            value={activeCard.targetChars}
                            onChange={(e) =>
                              updateCard(activeCard.id, {
                                targetChars: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                          />
                        </div>
                      </div>

                      <div className="field-row">
                        <label>{ja ? 'あらすじ・起こる出来事' : 'Scene Summary'}</label>
                        <textarea
                          className="text-input"
                          rows={4}
                          placeholder={
                            ja
                              ? 'この章・シーンで起きる中心イベントや感情の変化を記入…'
                              : 'Key events and emotional shifts in this scene...'
                          }
                          value={activeCard.summary}
                          onChange={(e) => updateCard(activeCard.id, { summary: e.target.value })}
                        />
                      </div>

                      <div className="field-row">
                        <label>{ja ? '伏線・執筆メモ' : 'Foreshadowing & Notes'}</label>
                        <textarea
                          className="text-input"
                          rows={2}
                          placeholder={ja ? '回収する伏線や小道具メモ…' : 'Clues, props, notes...'}
                          value={activeCard.notes}
                          onChange={(e) => updateCard(activeCard.id, { notes: e.target.value })}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="empty-hint">
                      {ja ? '「＋追加」からプロットカードを作成してください。' : 'Add a plot card to begin.'}
                    </div>
                  )}
                </div>
              </div>

              <div className="novel-modal-footer">
                <span className="novel-footer-hint">
                  {workspaceRoot
                    ? ja
                      ? 'ワークスペースの .onigiri-novel.json に自動保存されます'
                      : 'Auto-saved to .onigiri-novel.json in workspace'
                    : ja
                      ? 'アプリ内に自動保存されます'
                      : 'Auto-saved locally'}
                </span>
                <div className="novel-footer-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      const md = formatPlotCardsToMarkdown(project.plotCards, locale);
                      const title = `${project.title || (ja ? 'プロット構成' : 'Plot-Outline')}.md`;
                      onOpenInNewTab(title, `# ${project.title || (ja ? '作品プロット' : 'Novel Plot')}\n\n${project.logline ? `> ${project.logline}\n\n` : ''}${md}`);
                      onClose();
                    }}
                  >
                    <FilePlus2 size={14} />
                    <span>{ja ? 'プロットを新規タブで開く' : 'Open Outline in New Tab'}</span>
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const md = formatPlotCardsToMarkdown(project.plotCards, locale);
                      if (md) {
                        onInsertMarkdown(`\n${md}\n`);
                        onNotify(ja ? 'プロット構成を挿入しました' : 'Inserted plot outline');
                        onClose();
                      }
                    }}
                  >
                    <Plus size={14} />
                    <span>{ja ? '現在の文書へプロットを挿入' : 'Insert into Document'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'characters' && (
            <div className="novel-studio-pane">
              <div className="novel-split-grid">
                <div className="novel-sidebar-list">
                  <div className="novel-list-head">
                    <span>{ja ? `登場人物（${project.characters.length}名）` : `Characters (${project.characters.length})`}</span>
                    <button type="button" className="mini-pill-btn" onClick={addCharacter}>
                      <Plus size={12} />
                      <span>{ja ? '人物追加' : 'Add'}</span>
                    </button>
                  </div>
                  <div className="novel-card-items">
                    {project.characters.map((ch) => (
                      <div
                        key={ch.id}
                        className={`novel-list-item ${activeChar?.id === ch.id ? 'is-active' : ''}`}
                        onClick={() => setSelectedCharId(ch.id)}
                      >
                        <div className="novel-char-item-main">
                          <span className="novel-list-item-title">
                            {ch.name || (ja ? '名称未設定' : 'Unnamed')}
                          </span>
                          {ch.role && <span className="novel-char-role-sub">{ch.role}</span>}
                        </div>
                        <button
                          type="button"
                          className="icon-btn sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteCharacter(ch.id);
                          }}
                          title={ja ? '削除' : 'Delete'}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="novel-list-head" style={{ marginTop: 10 }}>
                    <span>{ja ? '人物間の関係（相関図エッジ）' : 'Relationships'}</span>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={addRelationship}
                      disabled={project.characters.length < 2}
                    >
                      <Plus size={12} />
                      <span>{ja ? '関係追加' : 'Add'}</span>
                    </button>
                  </div>
                  <div className="novel-rel-list">
                    {project.relationships.map((rel) => (
                      <div key={rel.id} className="novel-rel-row">
                        <select
                          className="select-input sm"
                          value={rel.fromId}
                          onChange={(e) => updateRelationship(rel.id, { fromId: e.target.value })}
                        >
                          {project.characters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={`mini-pill-btn ${rel.bidirectional ? 'is-active' : ''}`}
                          onClick={() =>
                            updateRelationship(rel.id, { bidirectional: !rel.bidirectional })
                          }
                          title={ja ? '片方向 / 双方向を切替' : 'Toggle bidirectional'}
                        >
                          {rel.bidirectional ? '↔' : '→'}
                        </button>
                        <select
                          className="select-input sm"
                          value={rel.toId}
                          onChange={(e) => updateRelationship(rel.id, { toId: e.target.value })}
                        >
                          {project.characters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          className="text-input sm"
                          placeholder={ja ? '関係（例：幼馴染・宿敵）' : 'Label'}
                          value={rel.label}
                          onChange={(e) => updateRelationship(rel.id, { label: e.target.value })}
                        />
                        <button
                          type="button"
                          className="icon-btn sm"
                          onClick={() => deleteRelationship(rel.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="novel-detail-editor">
                  {activeChar && (
                    <div className="novel-char-form">
                      <div className="novel-form-row-3">
                        <div className="field-row">
                          <label>{ja ? '名前' : 'Name'}</label>
                          <input
                            type="text"
                            className="text-input"
                            value={activeChar.name}
                            onChange={(e) => updateCharacter(activeChar.id, { name: e.target.value })}
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? 'ふりがな（ルビ出力用）' : 'Reading (Furigana)'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：あまみや れん' : 'Reading'}
                            value={activeChar.reading}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { reading: e.target.value })
                            }
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? '役割・立ち位置' : 'Role'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：主人公 / 探偵' : 'e.g. Detective'}
                            value={activeChar.role}
                            onChange={(e) => updateCharacter(activeChar.id, { role: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="novel-form-row-3">
                        <div className="field-row">
                          <label>{ja ? '一人称' : '1st Person Pronoun'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '私 / 僕 / 俺 / アタシ' : 'I'}
                            value={activeChar.firstPerson}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { firstPerson: e.target.value })
                            }
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? '二人称' : '2nd Person Pronoun'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '君 / あなた / お前 / 貴様' : 'you'}
                            value={activeChar.secondPerson}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { secondPerson: e.target.value })
                            }
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? '年齢・所属' : 'Age / Affiliation'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：24歳・時計工房' : 'Age / Group'}
                            value={activeChar.ageOrAffiliation}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { ageOrAffiliation: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="novel-form-row-2">
                        <div className="field-row">
                          <label>{ja ? '口調・セリフの特徴' : 'Speech Style & Tone'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：丁寧語だが皮肉屋、語尾に「〜ですね」' : 'Speech habits'}
                            value={activeChar.speechStyle}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { speechStyle: e.target.value })
                            }
                          />
                        </div>
                        <div className="field-row">
                          <label>{ja ? '目的・秘密・葛藤' : 'Goal / Secret'}</label>
                          <input
                            type="text"
                            className="text-input"
                            placeholder={ja ? '例：失踪した姉の懐中時計を探している' : 'Motivation'}
                            value={activeChar.goalOrSecret}
                            onChange={(e) =>
                              updateCharacter(activeChar.id, { goalOrSecret: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="field-row">
                        <label>{ja ? '性格・外見・設定メモ' : 'Personality & Bio'}</label>
                        <textarea
                          className="text-input"
                          rows={2}
                          value={activeChar.personality}
                          onChange={(e) =>
                            updateCharacter(activeChar.id, { personality: e.target.value })
                          }
                        />
                      </div>

                      <div className="novel-inline-actions">
                        <button
                          type="button"
                          className="mini-pill-btn"
                          onClick={() => {
                            const charMd = formatCharactersToMarkdown([activeChar], [], locale);
                            onOpenInNewTab(`${activeChar.name || 'Character'}.md`, charMd);
                            onNotify(
                              ja
                                ? `[[${activeChar.name}]] 用の設定ノートを作成しました`
                                : `Created character note for ${activeChar.name}`
                            );
                          }}
                        >
                          <FilePlus2 size={12} />
                          <span>
                            {ja
                              ? `[[${activeChar.name || '人物'}]].md 個別ノートを作成`
                              : 'Create [[Character]].md Note'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="novel-diagram-preview-box">
                    <div className="novel-list-head">
                      <span>{ja ? 'リアルタイム人物相関図（Mermaid）' : 'Live Relationship Diagram'}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="mini-pill-btn"
                          onClick={() => setDiagramDir((d) => (d === 'LR' ? 'TD' : 'LR'))}
                        >
                          <span>{diagramDir === 'LR' ? (ja ? '横配置 (LR)' : 'Horizontal') : (ja ? '縦配置 (TD)' : 'Vertical')}</span>
                        </button>
                        <button
                          type="button"
                          className="mini-pill-btn"
                          onClick={() => setShowMermaidCode((v) => !v)}
                        >
                          <span>{showMermaidCode ? (ja ? '図を表示' : 'Diagram') : 'Mermaid Code'}</span>
                        </button>
                      </div>
                    </div>
                    {showMermaidCode || !mermaidSvg ? (
                      <pre className="novel-mermaid-code">{mermaidCode}</pre>
                    ) : (
                      <div
                        className="novel-mermaid-svg"
                        dangerouslySetInnerHTML={{ __html: mermaidSvg }}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="novel-modal-footer">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    const prompt = buildCharacterSpeechPrompt(
                      project.characters,
                      project.relationships,
                      locale
                    );
                    void writeClipboardText(prompt);
                    triggerCopied(
                      'speech',
                      ja
                        ? 'AI執筆用の「一人称・口調維持プロンプト」をコピーしました'
                        : 'Copied AI character voice prompt'
                    );
                  }}
                >
                  {copiedFlag === 'speech' ? <Check size={14} /> : <Sparkles size={14} />}
                  <span>
                    {ja ? 'AI口調維持プロンプトをコピー' : 'Copy AI Character Voice Prompt'}
                  </span>
                </button>
                <div className="novel-footer-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      onInsertMarkdown(`\n\`\`\`mermaid\n${mermaidCode}\n\`\`\`\n`);
                      onNotify(ja ? '人物相関図を挿入しました' : 'Inserted relationship diagram');
                      onClose();
                    }}
                  >
                    <GitFork size={14} />
                    <span>{ja ? '相関図のみ挿入' : 'Insert Diagram Only'}</span>
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const md = formatCharactersToMarkdown(
                        project.characters,
                        project.relationships,
                        locale
                      );
                      onInsertMarkdown(`\n${md}\n`);
                      onNotify(ja ? '登場人物シートと相関図を挿入しました' : 'Inserted characters & diagram');
                      onClose();
                    }}
                  >
                    <Users size={14} />
                    <span>{ja ? '人物設定＋相関図を本文へ挿入' : 'Insert Cast & Diagram'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'convert' && (
            <div className="novel-studio-pane">
              <div className="novel-typeset-card">
                <div className="novel-typeset-head">
                  <div>
                    <h4>
                      {ja
                        ? '公募・商業出版向け 日本語小説組版ルール一括整形'
                        : 'Japanese Novel Typesetting Auto-Formatter'}
                    </h4>
                    <p className="novel-sub-desc">
                      {ja
                        ? `現在の原稿: 実文字数 ${currentManuscriptStats.novelBodyChars.toLocaleString()}字 / 400字詰め原稿用紙 ${currentManuscriptStats.manuscriptPages400.toLocaleString()}枚（${currentManuscriptStats.manuscriptLines20}行）・セリフ率 ${currentManuscriptStats.dialogueRatioPercent}%`
                        : `Body: ${currentManuscriptStats.novelBodyChars.toLocaleString()} chars / ${currentManuscriptStats.manuscriptPages400} sheets (400-char)`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={typesetPreview.changedLines === 0}
                    onClick={() => {
                      onReplaceMarkdown(typesetPreview.content);
                      onNotify(
                        ja
                          ? `小説組版ルールを適用しました（${typesetPreview.changedLines}行を整形）`
                          : `Formatted ${typesetPreview.changedLines} lines`
                      );
                    }}
                  >
                    <Wand2 size={14} />
                    <span>
                      {ja
                        ? `現在の原稿に適用（${typesetPreview.changedLines}行変更）`
                        : `Apply Typesetting (${typesetPreview.changedLines} lines)`}
                    </span>
                  </button>
                </div>

                <div className="novel-typeset-checks">
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={typesetOpts.indentParagraphs}
                      onChange={(e) =>
                        setTypesetOpts((o) => ({ ...o, indentParagraphs: e.target.checked }))
                      }
                    />
                    <span>{ja ? '地の文の段落行頭を全角1字下げする（　）' : 'Indent narrative paragraphs with fullwidth space'}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={typesetOpts.keepDialogueUnindented}
                      onChange={(e) =>
                        setTypesetOpts((o) => ({ ...o, keepDialogueUnindented: e.target.checked }))
                      }
                    />
                    <span>{ja ? '会話文（「『（など）の行頭空白を除去する' : 'Keep dialogue lines unindented'}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={typesetOpts.normalizeEllipsisAndDash}
                      onChange={(e) =>
                        setTypesetOpts((o) => ({
                          ...o,
                          normalizeEllipsisAndDash: e.target.checked,
                        }))
                      }
                    />
                    <span>{ja ? '三点リーダー（……）・ダッシュ（――）を2文字単位（偶数）に揃える' : 'Normalize …… and ―― to even pairs'}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={typesetOpts.spaceAfterExclamationQuestion}
                      onChange={(e) =>
                        setTypesetOpts((o) => ({
                          ...o,
                          spaceAfterExclamationQuestion: e.target.checked,
                        }))
                      }
                    />
                    <span>{ja ? '文中の「！」「？」直後に全角スペースを挿入（閉じ括弧前を除く）' : 'Insert fullwidth space after ！ and ？'}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={typesetOpts.stripPeriodBeforeCloseQuote}
                      onChange={(e) =>
                        setTypesetOpts((o) => ({
                          ...o,
                          stripPeriodBeforeCloseQuote: e.target.checked,
                        }))
                      }
                    />
                    <span>{ja ? '閉じ括弧直前の句点を除去する（「〜だ。」→「〜だ」）' : 'Remove period before closing quote (。」 -> 」)'}</span>
                  </label>
                </div>
              </div>

              <div className="novel-convert-section">
                <div className="novel-list-head">
                  <span>{ja ? '小説投稿サイト向け 書式一括変換プレビュー' : 'Submission Platform Format Converter'}</span>
                  <div className="novel-target-pills">
                    {(
                      [
                        { id: 'narou', label: ja ? '小説家になろう' : 'Narou' },
                        { id: 'kakuyomu', label: ja ? 'カクヨム' : 'Kakuyomu' },
                        { id: 'aozora', label: ja ? '青空文庫' : 'Aozora Bunko' },
                        { id: 'plain', label: ja ? 'ルビ除去テキスト' : 'Plain Text' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`mini-pill-btn ${convertTarget === item.id ? 'is-active' : ''}`}
                        onClick={() => setConvertTarget(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="novel-convert-hint">
                  {convertTarget === 'narou' &&
                    (ja
                      ? '「なろう」向け：《《傍点》》を「｜傍点《・・》」に自動変換し、見出し・区切り線・ルビ記法を投稿用テキストに整えます。'
                      : 'Converts 《《bouten》》 to dot-ruby ｜強調《・・》 and strips Markdown formatting for Narou.')}
                  {convertTarget === 'kakuyomu' &&
                    (ja
                      ? '「カクヨム」向け：｜漢字《かんじ》と《《傍点》》記法を活かし、Markdown見出しやリンク記号を除去します。'
                      : 'Preserves ｜漢字《かんじ》 and 《《bouten》》 while cleaning Markdown syntax for Kakuyomu.')}
                  {convertTarget === 'aozora' &&
                    (ja
                      ? '「青空文庫」向け：全角縦線ルビ・［＃「…」に傍点］・［＃中見出し］・［＃改ページ］注記へ変換します。'
                      : 'Converts headings, ruby, and bouten into Aozora Bunko ［＃...］ notation.')}
                  {convertTarget === 'plain' &&
                    (ja
                      ? 'ルビの読みや傍点記号・Markdown記法をすべて除去した純粋なプレーンテキストを生成します。'
                      : 'Strips all ruby readings, bouten markers, and Markdown syntax.')}
                </div>
                <textarea
                  className="text-input novel-convert-textarea"
                  rows={8}
                  readOnly
                  value={convertedOutput}
                />
              </div>

              <div className="novel-modal-footer">
                <span className="novel-footer-hint">
                  {ja
                    ? `変換後の文字数: ${convertedOutput.length.toLocaleString()} 文字`
                    : `Converted length: ${convertedOutput.length.toLocaleString()} chars`}
                </span>
                <div className="novel-footer-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      const suffix =
                        convertTarget === 'narou'
                          ? 'なろう用'
                          : convertTarget === 'kakuyomu'
                            ? 'カクヨム用'
                            : convertTarget === 'aozora'
                              ? '青空文庫用'
                              : 'プレーン';
                      onOpenInNewTab(`変換原稿_${suffix}.txt`, convertedOutput);
                      onClose();
                    }}
                  >
                    <FilePlus2 size={14} />
                    <span>{ja ? '変換結果を新規タブで開く' : 'Open in New Tab'}</span>
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      void writeClipboardText(convertedOutput);
                      triggerCopied(
                        'converted',
                        ja
                          ? '変換済み原稿をクリップボードにコピーしました（そのまま投稿欄へ貼り付け可能）'
                          : 'Copied converted manuscript to clipboard'
                      );
                    }}
                  >
                    {copiedFlag === 'converted' ? <Check size={14} /> : <ClipboardCopy size={14} />}
                    <span>{ja ? '変換結果をコピー（投稿用）' : 'Copy Converted Text'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
