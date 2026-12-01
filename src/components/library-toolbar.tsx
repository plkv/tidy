import type { ReactNode } from "react";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { Icon } from "./ui/icon";
import { copy } from "../content";
export function LibraryToolbar({
  query,
  onQuery,
  sort,
  onSort,
  mobileFilters,
  trailing,
}: {
  mobileFilters?: ReactNode;
  trailing?: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  sort: string;
  onSort: (sort: string) => void;
}) {
  return (
    <div className="toolbar">
      <div className="search-field">
        <Icon name="search" />
        <Input
          type="search"
          aria-label={copy.search}
          placeholder={copy.search}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      {mobileFilters}
      <Select aria-label={copy.sort} value={sort} onValueChange={onSort}>
        <option value="newest">{copy.newest}</option>
        <option value="oldest">{copy.oldest}</option>
        <option value="name">{copy.alphabetical}</option>
        <option value="name-desc">{copy.alphabeticalDesc}</option>
        <option value="category">{copy.byCategory}</option>
        <option value="category-desc">{copy.byCategoryDesc}</option>
      </Select>
      {trailing}
    </div>
  );
}
