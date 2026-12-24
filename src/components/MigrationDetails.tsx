import type { MigrationReport } from '../domain/types';

export function MigrationDetails({ report }: { report: MigrationReport }) {
  return (
    <div className="migration">
      <h3>What was converted</h3>
      <ul>
        {report.notes.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
      {report.dropped.length > 0 && (
        <>
          <h3>Not carried over</h3>
          <ul>
            {report.dropped.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
