// Core 4.1.0: Hibernate's own picture, Tabler's snowflake. Aster gave it Sleep's moon, which was right where Hibernate took
// Sleep's place; in Core both stand side by side, and the moon beside the power button read as Sleep.
export const HIBERNATE_PATH = <path d="M10 4l2 1l2 -1M12 2v6.5l3 1.72M17.928 6.268l.134 2.232l1.866 1.232M20.66 7l-5.629 3.25l.01 3.458M19.928 14.268l-1.866 1.232l-.134 2.232M20.66 17l-5.629 -3.25l-2.99 1.738M14 20l-2 -1l-2 1M12 22v-6.5l-3 -1.72M6.072 17.732l-.134 -2.232l-1.866 -1.232M3.34 17l5.629 -3.25l-.01 -3.458M4.072 9.732l1.866 -1.232l.134 -2.232M3.34 7l5.629 3.25l2.99 -1.738" />;

export function HibernateIcon() {
  return <svg className="aster-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{HIBERNATE_PATH}</svg>;
}
