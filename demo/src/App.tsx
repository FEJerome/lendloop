import { useEffect, useMemo, useState } from "react";
import {
  ACTIVE_STATUSES,
  approve,
  cancel,
  confirmReturned,
  initialState,
  isToolAvailable,
  markReturned,
  reject,
  requestLoan,
  requestReturn,
  type DemoState,
  type Loan,
  type Role,
  type ToolId,
} from "./machine";
import { buildWindowPresets, type WindowPreset } from "./presets";
import { detectLang, dictionaries, persistLang, type Dictionary, type Lang } from "./i18n";
import { LoopMark, ToolIcon } from "./icons";

const TOOL_IDS: ToolId[] = ["drill", "ladder", "mower"];

type FeedbackKey = keyof Dictionary["feedback"];

interface Notice {
  key: FeedbackKey;
}

function useDemoMachine() {
  const [state, setState] = useState<DemoState>(initialState);
  const [notice, setNotice] = useState<Notice | null>(null);

  const run = (feedback: FeedbackKey, transition: (prev: DemoState) => DemoState) => {
    try {
      // Compute eagerly: a failed transition must produce neither a state
      // change nor a success notice (fail closed).
      const next = transition(state);
      setState(next);
      setNotice({ key: feedback });
    } catch {
      // The UI gates every illegal transition, so reaching this means a bug;
      // keep the previous state and show no success feedback.
    }
  };

  const reset = () => {
    setState(initialState());
    setNotice(null);
  };

  return { state, notice, run, reset };
}

function StatusPill({ status, t }: { status: Loan["status"]; t: Dictionary }) {
  return <span className={`loan-status status-${status}`}>{t.status[status]}</span>;
}

function LoanRow({
  loan,
  role,
  t,
  onAction,
}: {
  loan: Loan;
  role: Role;
  t: Dictionary;
  onAction: (action: string, loanId: string) => void;
}) {
  return (
    <div className="loan-row" data-loan-id={loan.id} data-status={loan.status}>
      <div className="loan-main">
        <div className="loan-title-line">
          <h3>{t.tools[loan.toolId].name}</h3>
          <StatusPill status={loan.status} t={t} />
        </div>
        <p className="loan-dates">
          {t.loanWindow}: {loan.startDate} → {loan.endDate}
        </p>
        {loan.status === "returnRequested" && role === "borrower" && (
          <span className="loan-hint">{t.awaitingOwner}</span>
        )}
      </div>
      <div className="loan-actions">
        {role === "owner" && loan.status === "requested" && (
          <>
            <button className="primary-action" type="button" onClick={() => onAction("approve", loan.id)}>
              {t.approve}
            </button>
            <button className="secondary-action" type="button" onClick={() => onAction("reject", loan.id)}>
              {t.reject}
            </button>
          </>
        )}
        {role === "borrower" && loan.status === "requested" && (
          <button className="secondary-action" type="button" onClick={() => onAction("cancel", loan.id)}>
            {t.cancelAction}
          </button>
        )}
        {role === "borrower" && loan.status === "approved" && (
          <>
            <button className="primary-action" type="button" onClick={() => onAction("requestReturn", loan.id)}>
              {t.requestReturn}
            </button>
            <button className="secondary-action" type="button" onClick={() => onAction("cancel", loan.id)}>
              {t.cancelAction}
            </button>
          </>
        )}
        {role === "borrower" && loan.status === "returnRequested" && (
          <button className="secondary-action" type="button" onClick={() => onAction("cancel", loan.id)}>
            {t.cancelAction}
          </button>
        )}
        {role === "owner" && loan.status === "approved" && (
          <>
            <button className="primary-action" type="button" onClick={() => onAction("markReturned", loan.id)}>
              {t.markReturned}
            </button>
            <button className="secondary-action" type="button" onClick={() => onAction("cancel", loan.id)}>
              {t.cancelAction}
            </button>
          </>
        )}
        {role === "owner" && loan.status === "returnRequested" && (
          <>
            <button className="primary-action" type="button" onClick={() => onAction("confirmReturned", loan.id)}>
              {t.confirmReturned}
            </button>
            <button className="secondary-action" type="button" onClick={() => onAction("cancel", loan.id)}>
              {t.cancelAction}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function LoanList({
  loans,
  role,
  t,
  emptyActive,
  onAction,
}: {
  loans: Loan[];
  role: Role;
  t: Dictionary;
  emptyActive: string;
  onAction: (action: string, loanId: string) => void;
}) {
  const active = loans.filter((loan) => ACTIVE_STATUSES.includes(loan.status));
  const history = loans.filter((loan) => !ACTIVE_STATUSES.includes(loan.status));

  return (
    <div className="loan-list-wrap">
      <h3 className="loan-group-title">{t.activeGroup}</h3>
      {active.length === 0 ? (
        <p className="loan-group-empty">{emptyActive}</p>
      ) : (
        <div className="loan-list">
          {active.map((loan) => (
            <LoanRow key={loan.id} loan={loan} role={role} t={t} onAction={onAction} />
          ))}
        </div>
      )}
      <h3 className="loan-group-title">{t.historyGroup}</h3>
      {history.length === 0 ? (
        <p className="loan-group-empty">{t.emptyHistory}</p>
      ) : (
        <div className="loan-list">
          {history.map((loan) => (
            <LoanRow key={loan.id} loan={loan} role={role} t={t} onAction={onAction} />
          ))}
        </div>
      )}
    </div>
  );
}

function RequestDialog({
  toolId,
  t,
  onClose,
  onSubmit,
}: {
  toolId: ToolId;
  t: Dictionary;
  onClose: () => void;
  onSubmit: (preset: WindowPreset) => void;
}) {
  const presets = useMemo(() => buildWindowPresets(), []);
  const [selectedId, setSelectedId] = useState(presets[0].id);
  const selected = presets.find((preset) => preset.id === selectedId) ?? presets[0];

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div
        className="request-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="request-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button className="dialog-close" type="button" aria-label={t.dialogBack} onClick={onClose}>
          ×
        </button>
        <h2 id="request-dialog-title">{t.dialogTitle}</h2>
        <p className="date-basis">
          {t.dialogFor} <strong>{t.tools[toolId].name}</strong>
        </p>
        <p className="date-basis">{t.dateBasisNote}</p>
        <fieldset className="preset-fieldset">
          <legend>{t.chooseWindow}</legend>
          {presets.map((preset) => (
            <label key={preset.id} className="preset-option">
              <input
                type="radio"
                name="loan-window"
                value={preset.id}
                checked={selectedId === preset.id}
                onChange={() => setSelectedId(preset.id)}
              />
              <span>
                {t.windowPresets[preset.id]}
                <small>
                  {preset.range.startDate} → {preset.range.endDate}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
        <button className="primary-action" type="button" onClick={() => onSubmit(selected)}>
          {t.sendRequest}
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [role, setRole] = useState<Role>("borrower");
  const [dialogTool, setDialogTool] = useState<ToolId | null>(null);
  const { state, notice, run, reset } = useDemoMachine();
  const t = dictionaries[lang];

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  const switchLang = () => {
    const next: Lang = lang === "en" ? "zh" : "en";
    persistLang(next);
    setLang(next);
  };

  const handleAction = (action: string, loanId: string) => {
    switch (action) {
      case "approve":
        run("approved", (prev) => approve(prev, loanId, role));
        break;
      case "reject":
        run("rejected", (prev) => reject(prev, loanId, role));
        break;
      case "cancel":
        run("cancelled", (prev) => cancel(prev, loanId, role));
        break;
      case "requestReturn":
        run("returnRequested", (prev) => requestReturn(prev, loanId, role));
        break;
      case "markReturned":
        run("returned", (prev) => markReturned(prev, loanId, role));
        break;
      case "confirmReturned":
        run("returned", (prev) => confirmReturned(prev, loanId, role));
        break;
    }
  };

  // All loans in this demo belong to the visitor-as-borrower and the
  // owner persona owns every tool, so both lists read from the same state.
  const loansNewestFirst = [...state.loans].reverse();

  return (
    <div className="demo-root">
      <div className="demo-banner" role="note">
        {t.demoBanner}
      </div>

      <header className="demo-header">
        <span className="brand">
          <LoopMark className="loop-mark" />
          <span>LendLoop</span>
        </span>
        <div className="header-actions">
          <button className="secondary-action" type="button" onClick={switchLang} data-testid="lang-toggle">
            {t.langToggle}
          </button>
          <button className="secondary-action" type="button" onClick={reset} data-testid="reset">
            {t.reset}
          </button>
        </div>
      </header>

      <div className="role-bar">
        <span className="role-label">{t.roleLabel}</span>
        <div className="role-switch" role="group" aria-label={t.roleLabel}>
          <button
            type="button"
            className="filter-button"
            aria-pressed={role === "borrower"}
            onClick={() => setRole("borrower")}
            data-testid="role-borrower"
          >
            {t.roleBorrower}
          </button>
          <button
            type="button"
            className="filter-button"
            aria-pressed={role === "owner"}
            onClick={() => setRole("owner")}
            data-testid="role-owner"
          >
            {t.roleOwner}
          </button>
        </div>
        <p className="role-hint">{t.roleHint}</p>
      </div>

      {notice && (
        <p className="demo-notice" role="status" data-testid="notice">
          {t.feedback[notice.key]}
        </p>
      )}

      <main className="demo-main">
        {role === "borrower" ? (
          <>
            <section className="shelf" aria-labelledby="shelf-title">
              <h2 id="shelf-title">{t.shelfTitle}</h2>
              <p className="shelf-note">{t.shelfNote}</p>
              <div className="tool-list">
                {TOOL_IDS.map((toolId) => {
                  const available = isToolAvailable(state, toolId);
                  const ownActiveLoan = state.loans.find(
                    (loan) => loan.toolId === toolId && ACTIVE_STATUSES.includes(loan.status),
                  );
                  return (
                    <div className="tool-row" key={toolId} data-tool={toolId}>
                      <span className="tool-icon-wrap">
                        <ToolIcon toolId={toolId} />
                      </span>
                      <div className="tool-copy">
                        <h3>{t.tools[toolId].name}</h3>
                        <p>{t.tools[toolId].description}</p>
                      </div>
                      <div className="tool-availability">
                        {available && !ownActiveLoan && (
                          <>
                            <span className="availability">{t.available}</span>
                            <button
                              className="secondary-action request-action"
                              type="button"
                              onClick={() => setDialogTool(toolId)}
                            >
                              {t.requestThisTool}
                            </button>
                          </>
                        )}
                        {ownActiveLoan?.status === "requested" && (
                          <span className="loan-status status-requested">{t.requestedBadge}</span>
                        )}
                        {ownActiveLoan?.status === "approved" && (
                          <span className="loan-status status-approved">{t.onLoan}</span>
                        )}
                        {ownActiveLoan?.status === "returnRequested" && (
                          <span className="loan-status status-returnRequested">{t.returnPending}</span>
                        )}
                        {!available && !ownActiveLoan && (
                          <span className="loan-status status-approved">{t.onLoan}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="my-requests-title">
              <h2 id="my-requests-title">{t.myRequests}</h2>
              <LoanList
                loans={loansNewestFirst}
                role="borrower"
                t={t}
                emptyActive={t.emptyActiveBorrower}
                onAction={handleAction}
              />
            </section>
          </>
        ) : (
          <section aria-labelledby="incoming-title">
            <h2 id="incoming-title">{t.incoming}</h2>
            <LoanList
              loans={loansNewestFirst}
              role="owner"
              t={t}
              emptyActive={t.emptyActiveOwner}
              onAction={handleAction}
            />
          </section>
        )}
      </main>

      <footer className="demo-footer">
        <p>{t.footerNote}</p>
        <a href="https://github.com/FEJerome/lendloop" target="_blank" rel="noopener noreferrer">{t.sourceLink}</a>
      </footer>

      {dialogTool && (
        <RequestDialog
          toolId={dialogTool}
          t={t}
          onClose={() => setDialogTool(null)}
          onSubmit={(preset) => {
            run("requestSent", (prev) => requestLoan(prev, dialogTool, preset.range));
            setDialogTool(null);
          }}
        />
      )}
    </div>
  );
}
