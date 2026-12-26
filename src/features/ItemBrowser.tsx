import { TrashUndo } from '../components/TrashUndo';
import { useRef, useState, type ReactNode, type ComponentRef } from 'react';
import {
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { useMemory, useTheme } from '../hooks/useMemory';
import {
  queryInventory,
  groupInventory,
  type GroupBy,
  type InventoryQuery,
} from '../utils/inventory';
import type { Item } from '../types/models';
import { folderPath } from '../utils/folders';
import { placePath } from '../utils/memory';
import {
  ChoiceSheet,
  SearchBox,
  SegmentedChoice,
  type Choice,
} from '../components/controls';
import {
  Button,
  Copy,
  Empty,
  ErrorMessage,
  Icon,
  s,
  confirm,
} from '../components/ui';
import { ItemCard } from '../components/ItemCard';
import { FilterPanel } from '../components/FilterPanel';
import { SurpriseButton } from '../components/SurpriseButton';
import { Reveal } from '../components/Reveal';
type Row =
  | { kind: 'items'; id: string; items: Item[] }
  | { kind: 'group'; id: string; label: string; count: number }
  | { kind: 'leading'; id: string; render(): ReactNode };
const sorts: Choice[] = [
  { value: 'relevance', label: 'Best match' },
  { value: 'recent', label: 'Recently added' },
  { value: 'moved', label: 'Recently moved' },
  { value: 'name', label: 'Alphabetical' },
  { value: 'oldest', label: 'Oldest first' },
];
const groupChoices: Choice[] = [
  { value: 'items', label: 'Items' },
  { value: 'folders', label: 'Folders' },
  { value: 'places', label: 'Places' },
  { value: 'categories', label: 'Categories' },
];
export function ItemBrowser({
  initialView = 'all',
  initialText = '',
  scopePlaceId,
  scopeFolderId,
  autoFocus,
  forceList,
  header,
  leading = [],
  emptyMessage,
  onAdd,
}: {
  initialView?: InventoryQuery['view'];
  initialText?: string;
  scopePlaceId?: string;
  scopeFolderId?: string;
  autoFocus?: boolean;
  forceList?: boolean;
  header?: ReactNode;
  leading?: { id: string; render(): ReactNode }[];
  emptyMessage?: string;
  onAdd?(): void;
}) {
  const { data, repository } = useMemory();
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const [query, setQuery] = useState<InventoryQuery>({
    text: initialText,
    view: initialView,
    includeDescendants: !scopeFolderId,
    includeSubplaces: true,
    includeSubfolders: !scopeFolderId,
    sort: 'recent',
    layout: forceList ? 'list' : data.settings.defaultItemsView,
  });
  const rememberView =
    !scopePlaceId && !scopeFolderId && initialView === 'all' && !autoFocus;
  const searching = !!query.text.trim();
  const [searchSort, setSearchSort] =
    useState<InventoryQuery['sort']>('relevance');
  const [groupBy, setGroupBy] = useState<GroupBy>(
    scopePlaceId || scopeFolderId
      ? 'items'
      : (data.settings.inventoryGroupBy ?? 'items'),
  );
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sortOpen, setSortOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [anchor, setAnchor] = useState<{
    x: number;
    y: number;
    height: number;
  }>();
  const [trashed, setTrashed] = useState<Item>();
  const [error, setError] = useState<string>();
  const toolbar = useRef<ComponentRef<typeof View>>(null);
  const change = (patch: Partial<InventoryQuery>) => {
    if (!patch.layout) setCollapsed({});
    if (patch.text !== undefined && !patch.text.trim())
      setSearchSort('relevance');
    setQuery((previous) => ({ ...previous, ...patch }));
  };
  const effective = {
    ...query,
    sort: searching ? searchSort : query.sort,
    placeId: scopePlaceId ?? query.placeId,
    folderId: scopeFolderId ?? query.folderId,
  };
  const items = queryInventory(data, effective);
  const columns =
    query.layout === 'list' || width < 350 || fontScale > 1.3 ? 1 : 2;
  const groups =
    groupBy === 'items' ? [] : groupInventory(items, data, groupBy);
  const allCollapsed = groups.every(
    (group) => collapsed[`${groupBy}:${group.id}`],
  );
  const rows: Row[] = [];
  if (
    groupBy === 'items' &&
    !query.text.trim() &&
    !query.category &&
    !query.placeId &&
    !query.folderId &&
    query.view === 'all'
  )
    rows.push(...leading.map((row) => ({ ...row, kind: 'leading' as const })));
  const addItems = (values: Item[], prefix: string) => {
    for (let index = 0; index < values.length; index += columns)
      rows.push({
        kind: 'items',
        id: `${prefix}:${index}`,
        items: values.slice(index, index + columns),
      });
  };
  if (groupBy === 'items') addItems(items, 'all');
  else
    for (const group of groups) {
      rows.push({
        kind: 'group',
        id: group.id,
        label: group.label,
        count: group.items.length,
      });
      if (!collapsed[`${groupBy}:${group.id}`]) addItems(group.items, group.id);
    }
  const reset = () =>
    change({
      category: undefined,
      placeId: undefined,
      folderId: undefined,
      includeSubplaces: true,
      includeSubfolders: !scopeFolderId,
    });
  const chips: { label: string; clear(): void }[] = [];
  if (query.category)
    chips.push({
      label:
        query.category === 'uncategorized' ? 'Uncategorized' : query.category,
      clear: () => change({ category: undefined }),
    });
  if (query.placeId && !scopePlaceId)
    chips.push({
      label: `Place: ${placePath(query.placeId, data.places)}`,
      clear: () => change({ placeId: undefined }),
    });
  if (query.folderId && !scopeFolderId)
    chips.push({
      label:
        query.folderId === 'unfiled'
          ? 'Unfiled'
          : `Folder: ${folderPath(query.folderId, data.folders)}`,
      clear: () => change({ folderId: undefined }),
    });
  if (
    effective.placeId &&
    !(query.includeSubplaces ?? query.includeDescendants)
  )
    chips.push({
      label: 'Direct place only',
      clear: () => change({ includeSubplaces: true }),
    });
  if (
    effective.folderId &&
    effective.folderId !== 'unfiled' &&
    query.includeSubfolders !== !scopeFolderId
  )
    chips.push({
      label: query.includeSubfolders
        ? 'Includes subfolders'
        : 'Direct folder only',
      clear: () => change({ includeSubfolders: !scopeFolderId }),
    });
  const run = (work: Promise<unknown>) => {
    setError(undefined);
    void work.catch((e) => setError(e.message));
  };
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <SearchBox
        value={query.text}
        onChangeText={(text) => change({ text })}
        placeholder={
          scopePlaceId || scopeFolderId ? 'Search here…' : 'Find an item…'
        }
        autoFocus={autoFocus}
      />
      {trashed && (
        <TrashUndo
          key={trashed.id}
          item={trashed}
          onClose={() => setTrashed(undefined)}
        />
      )}
      <FlatList
        data={rows}
        keyExtractor={(row) => `${row.kind}:${row.id}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 12, paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {header}
            {initialView !== 'trash' && (
              <SegmentedChoice
                compact
                value={query.view}
                options={[
                  { value: 'all', label: 'Active' },
                  {
                    value: 'favorites',
                    label: 'Starred',
                    icon: 'star-outline',
                  },
                  {
                    value: 'archived',
                    label: 'Archived',
                    icon: 'archive-outline',
                  },
                ]}
                onChange={(view) =>
                  change({ view: view as InventoryQuery['view'] })
                }
              />
            )}
            <View
              ref={toolbar}
              collapsable={false}
              style={[s.row, { flexWrap: 'wrap' }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Filter items"
                accessibilityState={{ expanded: !!anchor }}
                onPress={() => {
                  Keyboard.dismiss();
                  toolbar.current?.measureInWindow((x, y, _width, height) =>
                    setAnchor({ x, y, height }),
                  );
                }}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  backgroundColor: colors.soft,
                  justifyContent: 'center',
                }}
              >
                <Copy>Filters{chips.length ? ` · ${chips.length}` : ''}</Copy>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose sort order"
                onPress={() => setSortOpen(true)}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Copy style={{ fontSize: 12 }}>
                  {sorts.find((sort) => sort.value === effective.sort)?.label} ▾
                </Copy>
              </Pressable>
            </View>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Group items"
                onPress={() => setGroupOpen(true)}
                style={{
                  flexGrow: 1,
                  minHeight: 44,
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                  borderRadius: 12,
                  backgroundColor: colors.soft,
                }}
              >
                <Copy style={{ fontSize: 13 }}>
                  {groupBy === 'items' ? 'Group by' : `Grouped by ${groupBy}`} ▾
                </Copy>
              </Pressable>
              <View style={{ flexGrow: 1, minWidth: 152 }}>
                <SegmentedChoice
                  compact
                  value={query.layout}
                  options={[
                    { value: 'grid', label: 'Grid', icon: 'grid-outline' },
                    { value: 'list', label: 'List', icon: 'list-outline' },
                  ]}
                  onChange={(value) => {
                    const layout = value as InventoryQuery['layout'];
                    change({ layout });
                    if (rememberView)
                      run(repository.settings({ defaultItemsView: layout }));
                  }}
                />
              </View>
            </View>
            {!!chips.length && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
                keyboardShouldPersistTaps="handled"
              >
                {chips.map((chip) => (
                  <Pressable
                    key={chip.label}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${chip.label} filter`}
                    onPress={chip.clear}
                    style={{
                      minHeight: 44,
                      justifyContent: 'center',
                      paddingHorizontal: 10,
                      borderRadius: 12,
                      backgroundColor: colors.soft,
                    }}
                  >
                    <Copy style={{ fontSize: 12 }}>{chip.label} ×</Copy>
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  onPress={reset}
                  style={{ minHeight: 44, justifyContent: 'center' }}
                >
                  <Copy>Reset</Copy>
                </Pressable>
              </ScrollView>
            )}
            <Copy muted style={{ fontSize: 12 }}>
              {items.length} {items.length === 1 ? 'item' : 'items'}
              {effective.placeId
                ? ` · In ${placePath(effective.placeId, data.places)}${query.includeSubplaces ? ' including subplaces' : ' directly here'}`
                : ''}
              {effective.folderId
                ? ` · ${effective.folderId === 'unfiled' ? 'Unfiled' : folderPath(effective.folderId, data.folders)}${effective.folderId !== 'unfiled' ? (query.includeSubfolders ? ' including subfolders' : ' directly here') : ''}`
                : ''}
            </Copy>
            {(scopePlaceId || scopeFolderId) && searching && (
              <Button
                secondary
                title="Search everywhere"
                onPress={() =>
                  router.push({
                    pathname: '/items',
                    params: { query: query.text },
                  })
                }
              />
            )}
            {groups.length > 1 && (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setCollapsed(
                    allCollapsed
                      ? {}
                      : Object.fromEntries(
                          groups.map((group) => [
                            `${groupBy}:${group.id}`,
                            true,
                          ]),
                        ),
                  )
                }
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Copy style={{ fontSize: 12 }}>
                  {allCollapsed ? 'Expand all' : 'Collapse all'} ·{' '}
                  {groups.length} {groupBy}
                </Copy>
              </Pressable>
            )}
            {initialView === 'trash' && !!items.length && (
              <Button
                danger
                title="Empty Trash"
                onPress={() => {
                  void confirm(
                    'Empty Trash?',
                    'Permanently delete every trashed item, its history, and photos no longer used elsewhere? This cannot be undone.',
                  ).then((yes) => {
                    if (yes) run(repository.emptyTrash());
                  });
                }}
              />
            )}
            <ErrorMessage message={error} />
          </View>
        }
        renderItem={({ item: row }) =>
          row.kind === 'leading' ? (
            row.render()
          ) : row.kind === 'group' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{
                expanded: !collapsed[`${groupBy}:${row.id}`],
              }}
              onPress={() =>
                setCollapsed((previous) => ({
                  ...previous,
                  [`${groupBy}:${row.id}`]: !previous[`${groupBy}:${row.id}`],
                }))
              }
              style={[
                s.row,
                {
                  minHeight: 52,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  backgroundColor: colors.soft,
                },
              ]}
            >
              <Copy style={{ flex: 1, fontWeight: '700' }}>
                {row.label} · {row.count}
              </Copy>
              <Icon
                name={
                  collapsed[`${groupBy}:${row.id}`]
                    ? 'chevron-down'
                    : 'chevron-up'
                }
                size={16}
              />
            </Pressable>
          ) : (
            <Reveal>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {row.items.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    onTrash={setTrashed}
                    list={query.layout === 'list'}
                  />
                ))}
                {columns === 2 && row.items.length === 1 && (
                  <View style={{ flex: 1 }} />
                )}
              </View>
            </Reveal>
          )
        }
        ListEmptyComponent={
          <View style={{ gap: 12 }}>
            <Empty
              title={
                query.text.trim() || chips.length
                  ? 'No matching items'
                  : initialView === 'trash'
                    ? 'Trash is empty.'
                    : 'No matching items here.'
              }
              message={
                query.text.trim() || chips.length
                  ? 'Try clearing the search or adjusting your filters.'
                  : initialView === 'trash'
                    ? 'Deleted items stay here until you restore or permanently remove them.'
                    : (emptyMessage ??
                      'Try resetting filters, or remember a new item. Organization is optional.')
              }
            />
            {!!query.text.trim() && (
              <Button
                secondary
                title="Clear search"
                onPress={() => change({ text: '' })}
              />
            )}
            {!!chips.length && (
              <Button secondary title="Reset filters" onPress={reset} />
            )}
            {query.view === 'all' && !query.text.trim() && !chips.length && (
              <Button
                title="Remember an item"
                onPress={onAdd ?? (() => router.push('/capture'))}
              />
            )}
          </View>
        }
        ListFooterComponent={
          query.view !== 'archived' && query.view !== 'trash' ? (
            <View style={{ marginTop: 20 }}>
              <SurpriseButton items={items} />
            </View>
          ) : undefined
        }
      />
      {anchor && (
        <FilterPanel
          anchor={anchor}
          query={query}
          scopePlaceId={scopePlaceId}
          scopeFolderId={scopeFolderId}
          change={change}
          reset={reset}
          onClose={() => setAnchor(undefined)}
        />
      )}
      <ChoiceSheet
        visible={groupOpen}
        title="Group items"
        options={[
          { value: 'items', label: 'No grouping' },
          ...groupChoices.slice(1),
        ]}
        selected={groupBy}
        onSelect={(value) => {
          const grouping = value as GroupBy;
          setGroupBy(grouping);
          setCollapsed({});
          if (rememberView) {
            run(repository.settings({ inventoryGroupBy: grouping }));
          }
        }}
        onClose={() => setGroupOpen(false)}
      />
      <ChoiceSheet
        visible={sortOpen}
        title="Sort items"
        options={
          searching ? sorts : sorts.filter((sort) => sort.value !== 'relevance')
        }
        selected={effective.sort}
        onSelect={(value) => {
          const sort = value as InventoryQuery['sort'];
          if (searching) setSearchSort(sort);
          else change({ sort });
        }}
        onClose={() => setSortOpen(false)}
      />
    </View>
  );
}
