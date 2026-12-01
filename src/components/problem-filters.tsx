import { Tag } from "./ui/tag";
import { copy } from "../content";

// Above the Unavailable list: All, then one button per kind of problem with
// its count. The chosen one is filled; All or a second click shows every kind.
export function ProblemFilters({
  problems,
  problem,
  onProblem,
}: {
  problems: [string, number][];
  problem: string;
  onProblem: (kind: string) => void;
}) {
  if (!problems.length) return null;
  return (
    <div className="problem-filters" role="group" aria-label={copy.problemFilters}>
      <Tag
        className="problem-filter"
        aria-pressed={!problem}
        onClick={() => onProblem("")}
      >
        {copy.allProblems}
        <span className="problem-count">
          {problems.reduce((sum, [, count]) => sum + count, 0)}
        </span>
      </Tag>
      {problems.map(([kind, count]) => (
        <Tag
          key={kind}
          className="problem-filter"
          aria-pressed={problem === kind}
          onClick={() => onProblem(kind)}
        >
          {copy.problemKinds[kind as keyof typeof copy.problemKinds]}
          <span className="problem-count">{count}</span>
        </Tag>
      ))}
    </div>
  );
}
