import {
    CellContext,
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    Row,
    SortingState,
} from "@tanstack/solid-table";
import { useDraft } from "../../contexts/DraftContext";
import { Role } from "@draftgap/core/src/models/Role";
import {
    getSuggestions,
    Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { DATASET_DAYS } from "@draftgap/core/src/models/dataset/Dataset";
import { getLaneMatchupRating } from "@draftgap/core/src/draft/lane";
import { createCounterPickRisk } from "@draftgap/core/src/draft/counter-risk";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { Table } from "../common/Table";
import ChampionCell from "../common/ChampionCell";
import { RoleCell } from "../common/RoleCell";
import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import { Icon } from "solid-heroicons";
import { star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { RatingText } from "../common/RatingText";
import { createMustSelectToast } from "../../utils/toast";
import { useUser } from "../../contexts/UserContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { informationCircle } from "solid-heroicons/solid-mini";
import { Dialog } from "../common/Dialog";
import { ChampionDraftAnalysisDialog } from "../dialogs/ChampionDraftAnalysisDialog";
import { Team } from "@draftgap/core/src/models/Team";
import { championMatchesSearch } from "../../utils/search";
import { focusSearch } from "./Search";
import { createTableKeyboardNavigation } from "../../hooks/createTableKeyboardNavigation";
import { ChampionContextMenuContent } from "./ChampionContextMenu";
import { championName } from "../../utils/i18n";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;
import {
    PreviewDraftAnalysisProvider,
    PreviewPick,
    useDraftAnalysis,
} from "../../contexts/DraftAnalysisContext";

function PreviewDialogContent(props: { pick: PreviewPick }) {
    // Champion shown in the dialog; starts at the previewed champion and can
    // change when clicking matchups/duos inside the dialog.
    const [shown, setShown] = createSignal<{
        team: Team;
        championKey: string;
    }>(
        untrack(() => ({
            team: props.pick.team,
            championKey: props.pick.championKey,
        })),
    );

    return (
        <ChampionDraftAnalysisDialog
            team={shown().team}
            championKey={shown().championKey}
            openChampionDraftAnalysisModal={(team, championKey) =>
                setShown({ team, championKey })
            }
        />
    );
}

export default function DraftTable() {
    const { dataset, fullDataset } = useDataset();
    const {
        selection,
        selectedChampionKey,
        pickChampion,
        select,
        allBans,
        ownedChampions,
        allyTeam,
        opponentTeam,
    } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        draftAnalysisConfig,
        analyzeHovers,
    } = useDraftAnalysis();
    const { search, roleFilter, favouriteFilter, setFavouriteFilter } =
        useDraftFilters();
    const { allySuggestions, opponentSuggestions } = useDraftSuggestions();
    const { isFavourite, setFavourite, config } = useUser();

    const suggestions = () =>
        selection.team === "opponent"
            ? opponentSuggestions()
            : allySuggestions();

    // While searching, the positions below the minimum game count show too, as the champion was asked for
    const searching = createMemo(() => search() !== "");
    const allPositionSuggestions = createMemo(() => {
        if (!searching() || !dataset() || !fullDataset()) return undefined;

        const [team, enemy] =
            selection.team === "opponent"
                ? [opponentTeamComp(), allyTeamComp()]
                : [allyTeamComp(), opponentTeamComp()];
        return getSuggestions(dataset()!, fullDataset()!, team, enemy, {
            ...draftAnalysisConfig(),
            minGames: 0,
        });
    });

    // Games of a pick in the full dataset, for the small sample warning
    const fullDatasetGames = (suggestion: Suggestion) =>
        fullDataset()?.championData[suggestion.championKey]?.statsByRole[
            suggestion.role
        ]?.games ?? 0;
    const perWeek = (games: number) => (games / DATASET_DAYS) * 7;

    // How much the enemy gains by answering a pick in lane, see counter-risk.ts
    const counterPickRisk = createMemo(() => {
        if (!config.showAdvancedWinrates || !dataset() || !fullDataset()) {
            return undefined;
        }

        const unavailable = new Set(allBans());
        for (const pick of [...allyTeam, ...opponentTeam]) {
            // A hover only counts when hovers are analyzed
            if (pick.championKey && (!pick.hover || analyzeHovers())) {
                unavailable.add(pick.championKey);
            }
        }

        return createCounterPickRisk(
            dataset()!,
            fullDataset()!,
            selection.team === "opponent" ? allyTeamComp() : opponentTeamComp(),
            unavailable,
            draftAnalysisConfig(),
        );
    });

    const ownsChampion = (championKey: string) =>
        // If we don't have owned champions, we are not logged in, so we own all champions.
        ownedChampions().size === 0 || ownedChampions().has(championKey);

    const filteredSuggestions = () => {
        let filtered =
            search() && allPositionSuggestions()
                ? allPositionSuggestions()!.filter(
                      (s) => fullDatasetGames(s) > 0,
                  )
                : suggestions();
        if (!dataset()) {
            return filtered;
        }

        if (search()) {
            filtered = filtered.filter((s) =>
                championMatchesSearch(
                    dataset()!.championData[s.championKey],
                    search(),
                    config,
                ),
            );
        }

        if (roleFilter() !== undefined) {
            filtered = filtered.filter((s) => s.role === roleFilter());
        }

        if (favouriteFilter()) {
            filtered = filtered.filter((s) =>
                isFavourite(s.championKey, s.role),
            );
        }

        if (config.showFavouritesAtTop) {
            // Sort is normally in place, but then tanstack table does not see the update.
            filtered = [...filtered].sort((a, b) => {
                const aFav = isFavourite(a.championKey, a.role);
                const bFav = isFavourite(b.championKey, b.role);
                if (aFav && !bFav) {
                    return -1;
                } else if (!aFav && bFav) {
                    return 1;
                } else {
                    return 0;
                }
            });
        }

        if (config.banPlacement === "hidden") {
            filtered = filtered.filter((s) => !allBans().has(s.championKey));
        } else if (config.banPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aBanned = allBans().has(a.championKey);
                const bBanned = allBans().has(b.championKey);
                if (aBanned && !bBanned) {
                    return 1;
                } else if (!aBanned && bBanned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        if (config.unownedPlacement === "hidden") {
            filtered = filtered.filter((s) => ownsChampion(s.championKey));
        } else if (config.unownedPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aUnowned = !ownsChampion(a.championKey);
                const bUnowned = !ownsChampion(b.championKey);
                if (aUnowned && !bUnowned) {
                    return 1;
                } else if (!aUnowned && bUnowned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        return filtered;
    };

    // Role the champion in the selected slot is currently played in, so only
    // that row is highlighted instead of every role of the champion.
    const selectedChampionRole = () => {
        const key = selectedChampionKey();
        if (!key) return undefined;
        const comp =
            selection.team === "opponent" ? opponentTeamComp() : allyTeamComp();
        return [...comp.entries()].find(([, k]) => k === key)?.[0];
    };

    const isSelectedChampion = (suggestion: Suggestion) => {
        if (suggestion.championKey !== selectedChampionKey()) return false;
        const role = selectedChampionRole();
        return role === undefined || suggestion.role === role;
    };

    const [previewPick, setPreviewPick] = createSignal<PreviewPick>();
    const [showPreview, setShowPreview] = createSignal(false);

    function openPreview(championKey: string, role: Role | undefined) {
        if (!selection.team) return;
        setPreviewPick({
            team: selection.team,
            index: selection.index,
            championKey,
            role,
        });
        setShowPreview(true);
    }

    const columns: () => ColumnDef<Suggestion>[] = () => [
        {
            id: "favourite",
            header: () => (
                <button
                    class="inline-flex group"
                    onClick={() => setFavouriteFilter(!favouriteFilter())}
                >
                    <Icon
                        path={star}
                        class="w-6 inline group-hover:opacity-80 transition duration-200 ease-out"
                        classList={{
                            "opacity-50": !favouriteFilter(),
                            "opacity-100!": favouriteFilter(),
                        }}
                    />
                </button>
            ),
            accessorFn: (suggestion) => suggestion,
            cell: (info) => (
                <div class="flex items-center justify-center">
                    <Show
                        when={isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        )}
                        fallback={
                            <Icon
                                path={starOutline}
                                class="w-6 opacity-0 group-hover/row:opacity-50 transition duration-200 ease-out group-hover/cell:opacity-80!"
                            />
                        }
                    >
                        <Icon
                            path={star}
                            class="w-6 opacity-50 group-hover/cell:opacity-80 transition duration-200 ease-out"
                        />
                    </Show>
                </div>
            ),

            meta: {
                headerClass: "w-1",
                onClickCell: (
                    e: MouseEvent,
                    info: CellContext<Suggestion, unknown>,
                ) => {
                    e.stopPropagation();
                    setFavourite(
                        info.row.original.championKey,
                        info.row.original.role,
                        !isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        ),
                    );
                },
            },
            enableSorting: false,
        },
        {
            header: "Role",
            accessorFn: (suggestion) => suggestion.role,
            cell: (info) => <RoleCell role={info.getValue<Role>()} />,
            meta: {
                headerClass: "w-1",
            },
            sortDescFirst: false,
        },
        {
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            cell: (info) => (
                <ChampionCell championKey={info.getValue<string>()} />
            ),
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        ...(config.showAdvancedWinrates
            ? ([
                  {
                      header: "Champions",
                      meta: {
                          // Smaller than the Winrate column, so all columns fit next to each other
                          headerClass: "lg:text-base px-1",
                          cellClass: "lg:text-lg px-1",
                      },
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyChampionRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Matchups",
                      meta: {
                          // Smaller than the Winrate column, so all columns fit next to each other
                          headerClass: "lg:text-base px-1",
                          cellClass: "lg:text-lg px-1",
                      },
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.matchupRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Lane",
                      meta: {
                          // Smaller than the Winrate column, so all columns fit next to each other
                          headerClass: "lg:text-base px-1",
                          cellClass: "lg:text-lg px-1",
                      },
                      accessorFn: (suggestion) =>
                          getLaneMatchupRating(
                              suggestion.draftResult,
                              suggestion.role,
                              suggestion.championKey,
                          ),
                      cell: (info) => (
                          <div class="flex justify-end">
                              <Show
                                  when={info.getValue() !== undefined}
                                  fallback={
                                      <span class="text-neutral-500">-</span>
                                  }
                              >
                                  <RatingText
                                      rating={info.getValue<number>()}
                                  />
                              </Show>
                          </div>
                      ),
                      sortUndefined: "last",
                  },
                  {
                      id: "counter",
                      meta: {
                          // Smaller than the Winrate column, so all columns fit next to each other
                          headerClass: "lg:text-base px-1",
                          cellClass: "lg:text-lg px-1",
                      },
                      header: () => (
                          <span
                              // @ts-ignore
                              use:tooltip={{
                                  content: (
                                      <>
                                          Your lane if the enemy answers this
                                          pick with its best counter, compared
                                          to the champion it would pick anyway.
                                          Below 50 means the pick can be
                                          countered, so it is safer to pick it
                                          late. A rare pick can look safe only
                                          because its matchups have few games.
                                      </>
                                  ),
                              }}
                          >
                              Counter
                          </span>
                      ),
                      accessorFn: (suggestion) => {
                          const risk = counterPickRisk()?.(
                              suggestion.role,
                              suggestion.championKey,
                          );
                          return risk ? -risk.risk : undefined;
                      },
                      cell: (info) => {
                          const counters = () =>
                              counterPickRisk()?.(
                                  info.row.original.role,
                                  info.row.original.championKey,
                              )?.counters ?? [];
                          return (
                              <div class="flex justify-end">
                                  <Show
                                      when={info.getValue() !== undefined}
                                      fallback={
                                          <span class="text-neutral-500">
                                              -
                                          </span>
                                      }
                                  >
                                      <span
                                          // @ts-ignore
                                          use:tooltip={{
                                              content: (
                                                  <>
                                                      Enemy's best answer:
                                                      <For each={counters()}>
                                                          {(counter) => (
                                                              <div>
                                                                  {championName(
                                                                      dataset()!
                                                                          .championData[
                                                                          counter
                                                                              .championKey
                                                                      ],
                                                                      config,
                                                                  )}{" "}
                                                                  (
                                                                  {
                                                                      displayNameByRole[
                                                                          counter
                                                                              .role
                                                                      ]
                                                                  }
                                                                  ), your
                                                                  matchup{" "}
                                                                  {(
                                                                      100 *
                                                                      ratingToWinrate(
                                                                          counter.matchupRating,
                                                                      )
                                                                  ).toFixed(2)}
                                                                  %
                                                              </div>
                                                          )}
                                                      </For>
                                                  </>
                                              ),
                                          }}
                                      >
                                          <RatingText
                                              rating={info.getValue<number>()}
                                          />
                                      </span>
                                  </Show>
                              </div>
                          );
                      },
                      sortUndefined: "last",
                  },
                  {
                      header: "Duos",
                      meta: {
                          // Smaller than the Winrate column, so all columns fit next to each other
                          headerClass: "lg:text-base px-1",
                          cellClass: "lg:text-lg px-1",
                      },
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyDuoRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        {
            header: "Winrate",
            accessorFn: (suggestion) => suggestion.draftResult.totalRating,
            cell: (info) => (
                <div class="flex justify-end">
                    <RatingText
                        rating={info.getValue<number>()}
                        // A pick below the minimum game count, shown while searching, gets the small sample warning
                        games={
                            perWeek(fullDatasetGames(info.row.original)) <
                            config.minGames
                                ? fullDatasetGames(info.row.original)
                                : undefined
                        }
                    />
                </div>
            ),
        },
        {
            id: "actions",
            cell: (info) => (
                <button
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        openPreview(
                            info.row.original.championKey,
                            info.row.original.role,
                        );
                    }}
                    class="py-2"
                >
                    <Icon
                        path={informationCircle}
                        class="w-5 h-5 opacity-40 hover:opacity-80 transition duration-150 ease-in-out"
                    />
                </button>
            ),
        },
    ];

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        get columns() {
            return columns();
        },
        state: {
            get sorting() {
                return sorting();
            },
        },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    function pick(row: Row<Suggestion>, e: MouseEvent | KeyboardEvent) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        pickChampion(
            selection.team,
            selection.index,
            row.original.championKey,
            row.original.role,
        );

        if (e instanceof KeyboardEvent) {
            focusSearch();
        }
    }

    createTableKeyboardNavigation("draft-table", (team) => select(team));

    return (
        <>
            <Table
                table={table}
                onClickRow={pick}
                rowClassName={(r) =>
                    isSelectedChampion(r.original)
                        ? "bg-neutral-800! shadow-[inset_3px_0_0_var(--color-neutral-300)]"
                        : allBans().has(r.original.championKey) ||
                            !ownsChampion(r.original.championKey)
                          ? "opacity-30"
                          : ""
                }
                rowContextMenu={(row) => (
                    <ChampionContextMenuContent
                        championKey={row.original.championKey}
                        role={row.original.role}
                        onAnalysis={
                            selection.team
                                ? () =>
                                      openPreview(
                                          row.original.championKey,
                                          row.original.role,
                                      )
                                : undefined
                        }
                    />
                )}
                id="draft-table"
            />
            <Dialog open={showPreview()} onOpenChange={setShowPreview}>
                <Show when={previewPick()} keyed>
                    {(pick) => (
                        <PreviewDraftAnalysisProvider pick={pick}>
                            <PreviewDialogContent pick={pick} />
                        </PreviewDraftAnalysisProvider>
                    )}
                </Show>
            </Dialog>
        </>
    );
}
