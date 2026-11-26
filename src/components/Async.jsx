/* Shared loading, error and paging pieces used by every page that calls the API. */
export function Loading({ text = 'Loading...' }) {
  return <div className="loading-box"><span className="spinner" aria-hidden="true" />{text}</div>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="error-box" role="alert">
      <strong>Something went wrong.</strong>
      <div>{error.message}</div>
      {onRetry && <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={onRetry}>Try again</button>}
    </div>
  );
}

/* Wraps a page section: shows the loader on the very first load, the error box when the API failed,
   and the content otherwise (children get the loaded data). */
export function Async({ state, children }) {
  if (state.error && !state.data) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!state.data) return <Loading />;
  return (
    <>
      {state.error && <ErrorBox error={state.error} onRetry={state.reload} />}
      {children(state.data)}
    </>
  );
}

export function Pagination({ page, pages, total, onPage }) {
  if (pages <= 1) return total ? <div className="pager"><span className="muted small">{total} item{total === 1 ? '' : 's'}</span></div> : null;
  return (
    <div className="pager">
      <span className="muted small">{total} items · page {page} of {pages}</span>
      <span className="pager-btns">
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}
