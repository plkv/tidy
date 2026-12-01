import { useState, type ReactNode } from "react";
import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { Tag, FilterChip } from "./ui/tag";
import { NavItem } from "./ui/nav-item";
import * as Menu from "./ui/menu";
import { SelectBox } from "./bookmarks/bookmark-card";
import { ViewSwitch } from "./view-switch";
import { TagIcon } from "../lib/tag-icons";
import type { ViewMode } from "../hooks/use-view-mode";
import { copy } from "../content";

const types = [
  ["--type-display", "48"],
  ["--type-l", "20"],
  ["--type-m", "16"],
  ["--type-m-minus", "15"],
  ["--type-s", "14"],
  ["--type-xs", "12"],
] as const;

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="kit-row">
      <span className="kit-name">{name}</span>
      <div className="kit-items">{children}</div>
    </div>
  );
}

// Every control of the library in one place, in the current theme, so sizes,
// states and spacing can be checked side by side.
export function KitPage({
  leading,
  onBack,
}: {
  leading?: ReactNode;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<ViewMode>("grid");
  const [sort, setSort] = useState("newest");
  const [checked, setChecked] = useState(true);
  return (
    <main className="main-content kit-page">
      <header className="page-header">
        <div className="page-heading">
          {leading}
          <h1>{copy.kitTitle}</h1>
        </div>
        <Button variant="outline" onClick={onBack}>
          {copy.library}
        </Button>
      </header>
      <section className="kit-section">
        <h2>{copy.kitType}</h2>
        {types.map(([token, size]) => (
          <div key={token} className="kit-type" data-token={token}>
            <span className="kit-name">
              {token} {size}
            </span>
            <span className="kit-sample">Tidy keeps sites by their look</span>
          </div>
        ))}
      </section>
      <section className="kit-section">
        <h2>{copy.kitButtons}</h2>
        {(["md", "sm"] as const).map((size) => (
          <Row key={size} name={size === "md" ? "md 40" : "sm 32"}>
            <Button size={size === "md" ? "default" : "sm"}>Save</Button>
            <Button size={size === "md" ? "default" : "sm"} variant="outline">
              Edit
            </Button>
            <Button size={size === "md" ? "default" : "sm"} variant="ghost">
              Cancel
            </Button>
            <Button size={size === "md" ? "default" : "sm"} variant="danger">
              Delete
            </Button>
            <Button size={size === "md" ? "default" : "sm"} disabled>
              Disabled
            </Button>
            <Button
              size={size === "md" ? "icon" : "icon-sm"}
              variant="ghost"
              tip={copy.settings}
            >
              <Icon name="settings" />
            </Button>
            <Button
              size={size === "md" ? "icon" : "icon-sm"}
              variant="outline"
              tip={copy.undo}
            >
              <Icon name="undo" />
            </Button>
          </Row>
        ))}
      </section>
      <section className="kit-section">
        <h2>{copy.kitFields}</h2>
        <Row name="md 40">
          <div className="search-field kit-search">
            <Icon name="search" />
            <Input
              type="search"
              placeholder={copy.search}
              aria-label={copy.search}
            />
          </div>
          <Select aria-label={copy.sort} value={sort} onValueChange={setSort}>
            <option value="newest">{copy.newest}</option>
            <option value="oldest">{copy.oldest}</option>
            <option value="name">{copy.alphabetical}</option>
            <option value="name-desc">{copy.alphabeticalDesc}</option>
          </Select>
          <ViewSwitch mode={mode} onMode={setMode} />
          <Button>{copy.add}</Button>
        </Row>
        <Row name="field">
          <Input placeholder="https://" aria-label="Address" />
        </Row>
      </section>
      <section className="kit-section">
        <h2>{copy.kitTags}</h2>
        <Row name="xs 28">
          <Tag className="tag-type">Agency</Tag>
          <Tag>Article</Tag>
          <Tag className="tag-with-icon">
            <TagIcon icon="palette" />
            design
          </Tag>
          <Tag className="tag-with-icon">
            <TagIcon icon="🔥" />
            culture
          </Tag>
          <FilterChip>design</FilterChip>
          <FilterChip removable={false}>{copy.clearFilters}</FilterChip>
        </Row>
        <Row name="select">
          <SelectBox
            checked={checked}
            label="Select"
            onToggle={() => setChecked((v) => !v)}
          />
          <SelectBox
            checked={!checked}
            label="Select"
            onToggle={() => setChecked((v) => !v)}
          />
        </Row>
      </section>
      <section className="kit-section">
        <h2>{copy.kitNavigation}</h2>
        <nav className="filter-nav kit-nav" aria-label={copy.kitNavigation}>
          <NavItem
            icon="bookmark"
            label={copy.all}
            count={2780}
            selected
            onClick={() => {}}
          />
          <NavItem
            leading={<TagIcon icon="palette" className="nav-tag-icon" />}
            label="agency refs"
            count={141}
            selected={false}
            onClick={() => {}}
            menu={
              <>
                <Menu.Item icon="edit">{copy.rename}</Menu.Item>
                <Menu.Item icon="trash" danger>
                  {copy.deleteTag}
                </Menu.Item>
              </>
            }
          />
        </nav>
        <Row name="menu">
          <Menu.Root>
            <Menu.Trigger asChild>
              <Button variant="outline">{copy.rowActions}</Button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start">
                <Menu.Item icon="edit">{copy.edit}</Menu.Item>
                <Menu.Item icon="trash" danger>
                  {copy.deleteSite}
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </Row>
        <Row name="toast">
          <div className="toast kit-toast" role="status">
            <span>{copy.sitesDeleted(3)}</span>
            <Button variant="outline" size="icon" tip={copy.undo}>
              <Icon name="undo" />
            </Button>
          </div>
        </Row>
      </section>
    </main>
  );
}
