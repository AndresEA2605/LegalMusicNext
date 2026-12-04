"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "../lib/supabase/client";
import { workErrorText } from "../lib/work-error";
import {
  buildWorkImportsFromGrid,
  extractArtistsFromWorkRows,
  extractPeopleCandidatesFromWorkRows,
  extractRowCreditLinks,
  normalizeDriveAudioUrl,
  normalizePersonKey,
  rowMatchesArtist,
  validateEditableWorkRows,
  workImportFieldSpecs,
  type WorkColumnMapping,
  type WorkImportField,
  type WorkImportRow,
  type WorkImportStatus,
  type WorkPersonCandidate,
  type WorkPersonType,
} from "../lib/works-spreadsheet";

type ParsedSpreadsheet = {
  sheetNames: string[];
  selectedSheet: string;
  detectedArtist: string | null;
  headers: string[];
  rows: string[][];
  suggestedMapping: WorkColumnMapping;
};

type ExistingStudioPerson = {
  id: string;
  display_name: string;
  roles: string[] | null;
};

type PersonCandidateEdit = {
  displayName: string;
  personType: WorkPersonType;
  roles: string[];
};

type WorksExcelImportProps = {
  studioId: string;
  userId: string;
  open: boolean;
  mode?: "works" | "people";
  onClose: () => void;
  onImported: (count: number) => Promise<void> | void;
  onPeopleAdded?: (count: number) => Promise<void> | void;
};

type QuickViewFilter = "all" | "has_blanks" | "with_isrc" | "without_isrc" | "with_drive" | "without_drive";
type PeopleFilterMode = "all" | "new" | "existing";

const personTypeLabels: Record<WorkPersonType, string> = {
  individual: "Persona",
  band: "Banda",
  company: "Empresa",
  other: "Otro",
};

const selectableCandidateRoles = ["Artista", "Productor/a musical", "Compositor/a"] as const;

const emptyMapping = Object.fromEntries(
  workImportFieldSpecs.map((spec) => [spec.field, null]),
) as WorkColumnMapping;

const statusLabels: Record<WorkImportStatus, string> = {
  borrador: "Borrador",
  en_proceso: "En proceso",
  lanzada: "Lanzada",
  archivada: "Archivada",
};

function hasBlankImportantFields(row: WorkImportRow) {
  return !row.audio_drive_url || !row.isrc || !row.genre || !row.work_type || !row.release_date;
}

export function WorksExcelImport({
  studioId,
  userId,
  open,
  mode = "works",
  onClose,
  onImported,
  onPeopleAdded,
}: WorksExcelImportProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [mapping, setMapping] = useState<WorkColumnMapping>(emptyMapping);
  const [editableRows, setEditableRows] = useState<WorkImportRow[]>([]);
  const [removedRowIds, setRemovedRowIds] = useState<Set<number>>(new Set());
  const [verifySheetArtist, setVerifySheetArtist] = useState(true);
  const [selectedArtistFilter, setSelectedArtistFilter] = useState("");
  const [processFilter, setProcessFilter] = useState<"" | WorkImportStatus>("");
  const [quickFilter, setQuickFilter] = useState<QuickViewFilter>("all");
  const [showAllRows, setShowAllRows] = useState(false);
  const [mappingOpen, setMappingOpen] = useState(false);
  const [showAllMapping, setShowAllMapping] = useState(false);

  const [existingPeople, setExistingPeople] = useState<ExistingStudioPerson[]>([]);
  const [loadingExistingPeople, setLoadingExistingPeople] = useState(false);
  const [personEdits, setPersonEdits] = useState<Record<string, PersonCandidateEdit>>({});
  const [selectedPersonKeys, setSelectedPersonKeys] = useState<Set<string>>(new Set());
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilterMode>("all");
  const [peopleSectionOpen, setPeopleSectionOpen] = useState(true);
  const [linkCreditsOnImport, setLinkCreditsOnImport] = useState(true);
  const [addingPeople, setAddingPeople] = useState(false);
  const [peopleNotice, setPeopleNotice] = useState<string | null>(null);

  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = parsing || importing || addingPeople;

  const loadExistingPeople = useCallback(async () => {
    if (!studioId) return [] as ExistingStudioPerson[];
    setLoadingExistingPeople(true);
    try {
      const supabase = createClient();
      const { data, error: queryError } = await supabase
        .from("people")
        .select("id, display_name, roles")
        .eq("studio_id", studioId);
      if (queryError) throw queryError;
      const list = (data ?? []) as ExistingStudioPerson[];
      setExistingPeople(list);
      return list;
    } catch {
      return [] as ExistingStudioPerson[];
    } finally {
      setLoadingExistingPeople(false);
    }
  }, [studioId]);

  useEffect(() => {
    if (!open) return;
    void loadExistingPeople();
  }, [open, loadExistingPeople]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onClose]);

  useEffect(() => {
    setSelectedFile(null);
    setParsed(null);
    setMapping(emptyMapping);
    setEditableRows([]);
    setRemovedRowIds(new Set());
    setSelectedArtistFilter("");
    setProcessFilter("");
    setQuickFilter("all");
    setPersonEdits({});
    setSelectedPersonKeys(new Set());
    setPeopleNotice(null);
    setError(null);
    setShowAllMapping(false);
    setShowAllRows(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [studioId]);

  const built = useMemo(() => {
    if (!parsed) return null;
    return buildWorkImportsFromGrid(parsed.headers, parsed.rows, mapping);
  }, [parsed, mapping]);

  useEffect(() => {
    if (!built) {
      setEditableRows([]);
      setRemovedRowIds(new Set());
      return;
    }
    setEditableRows(built.items);
    setRemovedRowIds(new Set());
  }, [built]);

  async function readSpreadsheet(file: File, sheetName?: string) {
    setParsing(true);
    setError(null);
    setPeopleNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (sheetName) formData.append("sheetName", sheetName);

      const response = await fetch("/api/works/import-spreadsheet", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });
      const body = await response.json() as ParsedSpreadsheet & { error?: string };
      if (!response.ok) throw new Error(body.error || "No se pudo procesar el archivo.");
      setSelectedFile(file);
      setParsed(body);
      setMapping(body.suggestedMapping);
      setMappingOpen(!body.suggestedMapping.title);
      setVerifySheetArtist(Boolean(body.detectedArtist));
      setSelectedArtistFilter("");
      setProcessFilter("");
      setQuickFilter("all");
      setPeopleFilter("all");
      setPeopleSectionOpen(true);
      setShowAllRows(false);
    } catch (readError) {
      setParsed(null);
      setMapping(emptyMapping);
      setEditableRows([]);
      setError(readError instanceof Error ? readError.message : "No se pudo leer el archivo.");
    } finally {
      setParsing(false);
    }
  }

  function resetSelection() {
    setSelectedFile(null);
    setParsed(null);
    setMapping(emptyMapping);
    setEditableRows([]);
    setRemovedRowIds(new Set());
    setVerifySheetArtist(true);
    setSelectedArtistFilter("");
    setProcessFilter("");
    setQuickFilter("all");
    setPersonEdits({});
    setSelectedPersonKeys(new Set());
    setPeopleFilter("all");
    setPeopleNotice(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function updateMapping(field: WorkImportField, header: string) {
    setError(null);
    setMapping((current) => ({ ...current, [field]: header || null }));
  }

  function updateRow(rowNumber: number, patch: Partial<WorkImportRow>) {
    setError(null);
    setEditableRows((current) => current.map((row) => (
      row.rowNumber === rowNumber ? { ...row, ...patch } : row
    )));
  }

  function removeRow(rowNumber: number) {
    setRemovedRowIds((current) => {
      const next = new Set(current);
      next.add(rowNumber);
      return next;
    });
  }

  const availableArtists = useMemo(() => extractArtistsFromWorkRows(editableRows), [editableRows]);

  const activeArtistTarget = useMemo(() => {
    if (parsed?.detectedArtist && verifySheetArtist) return parsed.detectedArtist;
    return selectedArtistFilter.trim() || null;
  }, [parsed?.detectedArtist, verifySheetArtist, selectedArtistFilter]);

  const artistVerifiedRows = useMemo(() => {
    const kept = editableRows.filter((row) => !removedRowIds.has(row.rowNumber));
    if (!activeArtistTarget) return kept;
    return kept.filter((row) => rowMatchesArtist(row, activeArtistTarget));
  }, [editableRows, removedRowIds, activeArtistTarget]);

  const excludedByArtistCount = useMemo(() => {
    if (!activeArtistTarget) return 0;
    const keptCount = editableRows.filter((row) => !removedRowIds.has(row.rowNumber)).length;
    return Math.max(0, keptCount - artistVerifiedRows.length);
  }, [editableRows, removedRowIds, activeArtistTarget, artistVerifiedRows.length]);

  const existingPeopleByKey = useMemo(() => {
    const map = new Map<string, ExistingStudioPerson>();
    for (const person of existingPeople) {
      const key = normalizePersonKey(person.display_name);
      if (key && !map.has(key)) map.set(key, person);
    }
    return map;
  }, [existingPeople]);

  const peopleCandidates = useMemo(
    () => extractPeopleCandidatesFromWorkRows(
      artistVerifiedRows,
      parsed?.detectedArtist && verifySheetArtist ? parsed.detectedArtist : null,
    ),
    [artistVerifiedRows, parsed?.detectedArtist, verifySheetArtist],
  );

  const candidatesSignature = useMemo(
    () => peopleCandidates.map((candidate) => candidate.key).join("|"),
    [peopleCandidates],
  );

  useEffect(() => {
    setSelectedPersonKeys(new Set(peopleCandidates.map((candidate) => candidate.key)));
    setPersonEdits((current) => {
      const next: Record<string, PersonCandidateEdit> = {};
      for (const candidate of peopleCandidates) {
        next[candidate.key] = current[candidate.key] ?? {
          displayName: candidate.displayName,
          personType: candidate.personType,
          roles: candidate.roles,
        };
      }
      return next;
    });
  }, [candidatesSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  function resolvePersonEdit(candidate: WorkPersonCandidate): PersonCandidateEdit {
    return personEdits[candidate.key] ?? {
      displayName: candidate.displayName,
      personType: candidate.personType,
      roles: candidate.roles,
    };
  }

  function findExistingPerson(candidate: WorkPersonCandidate): ExistingStudioPerson | null {
    const edit = resolvePersonEdit(candidate);
    const editedKey = normalizePersonKey(edit.displayName);
    return existingPeopleByKey.get(candidate.key) ?? (editedKey ? existingPeopleByKey.get(editedKey) ?? null : null);
  }

  function updatePersonEdit(key: string, patch: Partial<PersonCandidateEdit>, fallback: WorkPersonCandidate) {
    setError(null);
    setPeopleNotice(null);
    setPersonEdits((current) => {
      const prev = current[key] ?? {
        displayName: fallback.displayName,
        personType: fallback.personType,
        roles: fallback.roles,
      };
      return { ...current, [key]: { ...prev, ...patch } };
    });
  }

  function togglePersonSelected(key: string) {
    setError(null);
    setPeopleNotice(null);
    setSelectedPersonKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const newCandidates = useMemo(
    () => peopleCandidates.filter((candidate) => !findExistingPerson(candidate)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [peopleCandidates, personEdits, existingPeopleByKey],
  );

  const selectedNewCandidates = useMemo(
    () => newCandidates.filter((candidate) => selectedPersonKeys.has(candidate.key) && resolvePersonEdit(candidate).displayName.trim().length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [newCandidates, selectedPersonKeys, personEdits],
  );

  const filteredCandidates = useMemo(() => {
    if (peopleFilter === "all") return peopleCandidates;
    return peopleCandidates.filter((candidate) => {
      const exists = Boolean(findExistingPerson(candidate));
      return peopleFilter === "existing" ? exists : !exists;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peopleCandidates, peopleFilter, personEdits, existingPeopleByKey]);

  const visibleRows = useMemo(() => {
    return artistVerifiedRows.filter((row) => {
      if (processFilter && row.status !== processFilter) return false;
      if (quickFilter === "has_blanks") return hasBlankImportantFields(row);
      if (quickFilter === "with_isrc") return Boolean(row.isrc?.trim());
      if (quickFilter === "without_isrc") return !row.isrc?.trim();
      if (quickFilter === "with_drive") return Boolean(row.audio_drive_url?.trim());
      if (quickFilter === "without_drive") return !row.audio_drive_url?.trim();
      return true;
    });
  }, [artistVerifiedRows, processFilter, quickFilter]);

  const stats = useMemo(() => {
    let withDrive = 0;
    let withIsrc = 0;
    let withBlanks = 0;
    const byStatus: Record<WorkImportStatus, number> = {
      borrador: 0,
      en_proceso: 0,
      lanzada: 0,
      archivada: 0,
    };
    for (const row of artistVerifiedRows) {
      if (row.audio_drive_url?.trim()) withDrive += 1;
      if (row.isrc?.trim()) withIsrc += 1;
      if (hasBlankImportantFields(row)) withBlanks += 1;
      byStatus[row.status] += 1;
    }
    return {
      total: artistVerifiedRows.length,
      withDrive,
      withoutDrive: artistVerifiedRows.length - withDrive,
      withIsrc,
      withoutIsrc: artistVerifiedRows.length - withIsrc,
      withBlanks,
      byStatus,
    };
  }, [artistVerifiedRows]);

  const editErrors = useMemo(() => validateEditableWorkRows(artistVerifiedRows), [artistVerifiedRows]);
  const editErrorsByRow = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of editErrors) {
      if (!map.has(item.rowNumber)) map.set(item.rowNumber, item.message);
    }
    return map;
  }, [editErrors]);

  async function persistSelectedPeople(supabase: ReturnType<typeof createClient>) {
    const existingKeysSnapshot = new Set(existingPeopleByKey.keys());
    const batchKeys = new Set<string>();
    const payloads: Array<{
      candidateKey: string;
      studio_id: string;
      created_by: string;
      display_name: string;
      person_type: WorkPersonType;
      roles: string[];
    }> = [];

    for (const candidate of selectedNewCandidates) {
      const edit = resolvePersonEdit(candidate);
      const cleanName = edit.displayName.trim().slice(0, 180);
      const editedKey = normalizePersonKey(cleanName);
      if (!cleanName || !editedKey) continue;
      if (existingKeysSnapshot.has(candidate.key) || existingKeysSnapshot.has(editedKey)) continue;
      if (batchKeys.has(editedKey)) continue;
      batchKeys.add(editedKey);
      payloads.push({
        candidateKey: candidate.key,
        studio_id: studioId,
        created_by: userId,
        display_name: cleanName,
        person_type: edit.personType,
        roles: edit.roles,
      });
    }

    const insertedPeople: Array<ExistingStudioPerson & { candidateKey?: string }> = [];
    for (let offset = 0; offset < payloads.length; offset += 100) {
      const chunk = payloads.slice(offset, offset + 100);
      const { data, error: insertError } = await supabase
        .from("people")
        .insert(chunk.map(({ candidateKey: _ignored, ...rest }) => rest))
        .select("id, display_name, roles");
      if (insertError) throw insertError;
      const returned = (data ?? []) as ExistingStudioPerson[];
      returned.forEach((person, idx) => {
        insertedPeople.push({ ...person, candidateKey: chunk[idx]?.candidateKey });
      });
    }
    return insertedPeople;
  }

  async function handleAddSelectedPeopleOnly() {
    if (selectedNewCandidates.length === 0 || busy) return;
    setAddingPeople(true);
    setError(null);
    setPeopleNotice(null);
    try {
      const supabase = createClient();
      const inserted = await persistSelectedPeople(supabase);
      await loadExistingPeople();
      if (inserted.length > 0) {
        const namesSample = inserted.slice(0, 4).map((person) => person.display_name).join(", ");
        const extra = inserted.length > 4 ? ` y ${inserted.length - 4} más` : "";
        if (mode === "people") {
          resetSelection();
          await onPeopleAdded?.(inserted.length);
        } else {
          setPeopleNotice(
            `Se ${inserted.length === 1 ? "agregó 1 persona" : `agregaron ${inserted.length} personas`} a Personas (${namesSample}${extra}).`,
          );
          await onPeopleAdded?.(inserted.length);
        }
      } else {
        setPeopleNotice("Las personas seleccionadas ya existían en Personas.");
      }
    } catch (addError) {
      setError(workErrorText(addError));
    } finally {
      setAddingPeople(false);
    }
  }

  async function confirmImport() {
    if (artistVerifiedRows.length === 0 || busy) return;
    if (editErrors.length > 0) {
      setError(`Corrige ${editErrors.length === 1 ? "la fila marcada" : `las ${editErrors.length} filas marcadas`} antes de guardar.`);
      return;
    }

    setImporting(true);
    setError(null);
    setPeopleNotice(null);
    try {
      const supabase = createClient();
      const normalizedRows = artistVerifiedRows.map((item) => {
        const driveCheck = item.audio_drive_url?.trim()
          ? normalizeDriveAudioUrl(item.audio_drive_url)
          : { url: null };
        const isrcClean = (item.isrc ?? "").trim().toUpperCase();
        const iswcClean = (item.iswc ?? "").trim().toUpperCase();
        return {
          ...item,
          title: item.title.trim(),
          alternative_title: item.alternative_title?.trim() || null,
          work_type: item.work_type?.trim() || null,
          genre: item.genre?.trim() || null,
          release_date: item.release_date?.trim() || null,
          language: item.language?.trim() || null,
          isrc: isrcClean || null,
          iswc: iswcClean || null,
          audio_drive_url: driveCheck.url,
          description: item.description?.trim() || null,
          notes: item.notes?.trim() || null,
        };
      });

      const isrcs = normalizedRows.map((item) => item.isrc).filter((value): value is string => Boolean(value));
      const iswcs = normalizedRows.map((item) => item.iswc).filter((value): value is string => Boolean(value));

      if (isrcs.length > 0) {
        const { data: existingIsrc, error: isrcError } = await supabase
          .from("works")
          .select("isrc")
          .eq("studio_id", studioId)
          .in("isrc", isrcs);
        if (isrcError) throw isrcError;
        if (existingIsrc && existingIsrc.length > 0) {
          throw new Error(
            `Ya existe una obra con el ISRC ${existingIsrc[0].isrc} en este estudio. Edita o vacía ese ISRC en la tabla antes de importar.`,
          );
        }
      }

      if (iswcs.length > 0) {
        const { data: existingIswc, error: iswcError } = await supabase
          .from("works")
          .select("iswc")
          .eq("studio_id", studioId)
          .in("iswc", iswcs);
        if (iswcError) throw iswcError;
        if (existingIswc && existingIswc.length > 0) {
          throw new Error(
            `Ya existe una obra con el ISWC ${existingIswc[0].iswc} en este estudio. Edita o vacía ese ISWC antes de importar.`,
          );
        }
      }

      const newlyInsertedPeople = selectedNewCandidates.length > 0
        ? await persistSelectedPeople(supabase)
        : [];

      const personIdByKey = new Map<string, string>();
      for (const [key, person] of existingPeopleByKey.entries()) {
        personIdByKey.set(key, person.id);
      }
      for (const candidate of peopleCandidates) {
        const existingMatch = findExistingPerson(candidate);
        if (existingMatch) {
          personIdByKey.set(candidate.key, existingMatch.id);
        }
      }
      for (const inserted of newlyInsertedPeople) {
        const key = normalizePersonKey(inserted.display_name);
        if (key) personIdByKey.set(key, inserted.id);
        if (inserted.candidateKey) personIdByKey.set(inserted.candidateKey, inserted.id);
      }

      const payloadRows = normalizedRows.map((item) => ({
        studio_id: studioId,
        created_by: userId,
        title: item.title,
        alternative_title: item.alternative_title,
        status: item.status,
        allow_downloads: false,
        work_type: item.work_type,
        genre: item.genre,
        release_date: item.release_date,
        language: item.language,
        isrc: item.isrc,
        iswc: item.iswc,
        audio_drive_url: item.audio_drive_url,
        description: item.description,
        notes: item.notes,
      }));

      const insertedWorkIds: string[] = [];
      for (let offset = 0; offset < payloadRows.length; offset += 100) {
        const chunk = payloadRows.slice(offset, offset + 100);
        const { data: insertedChunk, error: insertError } = await supabase
          .from("works")
          .insert(chunk)
          .select("id");
        if (insertError) throw insertError;
        for (const insertedWork of (insertedChunk ?? []) as Array<{ id: string }>) {
          insertedWorkIds.push(insertedWork.id);
        }
      }

      if (linkCreditsOnImport && insertedWorkIds.length === normalizedRows.length && personIdByKey.size > 0) {
        const participantRows: Array<{
          studio_id: string;
          work_id: string;
          person_id: string;
          roles: string[];
          composition_percentage: null;
          lyrics_percentage: null;
          publishing_percentage: null;
          master_percentage: null;
        }> = [];

        for (let idx = 0; idx < normalizedRows.length; idx += 1) {
          const workId = insertedWorkIds[idx];
          const row = normalizedRows[idx];
          if (!workId) continue;
          const perWorkSeen = new Set<string>();
          for (const credit of extractRowCreditLinks(row)) {
            const personId = personIdByKey.get(credit.key);
            if (!personId || perWorkSeen.has(personId)) continue;
            perWorkSeen.add(personId);
            participantRows.push({
              studio_id: studioId,
              work_id: workId,
              person_id: personId,
              roles: credit.roles,
              composition_percentage: null,
              lyrics_percentage: null,
              publishing_percentage: null,
              master_percentage: null,
            });
          }
        }

        for (let offset = 0; offset < participantRows.length; offset += 200) {
          const chunk = participantRows.slice(offset, offset + 200);
          const { error: creditError } = await supabase
            .from("work_participants")
            .upsert(chunk, { onConflict: "studio_id,work_id,person_id" });
          if (creditError) throw creditError;
        }
      }

      const importedCount = payloadRows.length;
      if (newlyInsertedPeople.length > 0) {
        await onPeopleAdded?.(newlyInsertedPeople.length);
      }
      resetSelection();
      await onImported(importedCount);
    } catch (importError) {
      setError(workErrorText(importError));
    } finally {
      setImporting(false);
    }
  }

  if (!open) return null;

  const isPeopleMode = mode === "people";
  const displayedSpecs = showAllMapping
    ? workImportFieldSpecs
    : workImportFieldSpecs.filter(
      (spec) => spec.required
        || mapping[spec.field] !== null
        || spec.field === "artist_participants"
        || spec.field === "producers"
        || (!isPeopleMode && (spec.field === "audio_drive_url" || spec.field === "isrc")),
    );
  const rowsToRender = showAllRows ? visibleRows : visibleRows.slice(0, 25);

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        className="workflow-editor workflow-editor-wide works-excel-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="works-excel-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">IMPORTACIÓN MASIVA</p>
            <h2 id="works-excel-title">
              {isPeopleMode ? "Detectar personas y artistas desde Excel" : "Importar obras desde Excel"}
            </h2>
          </div>
          <button
            className="close-button"
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="works-excel-body">
          <div
            className={`works-excel-upload-bar ${dragging ? "is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (busy) return;
              const file = event.dataTransfer.files?.[0];
              if (file) void readSpreadsheet(file);
            }}
          >
            <div className="works-excel-upload-copy">
              <b>{selectedFile ? selectedFile.name : "Sube o arrastra tu archivo .xlsx o .csv"}</b>
              <small>
                {isPeopleMode
                  ? "Extraemos los artistas y productores detectados en tu archivo para que decidas cuáles agregar a Personas."
                  : "Detectamos tus obras, enlaces de Drive y los artistas o productores para que decidas si agregarlos también a Personas."}
              </small>
            </div>
            <div className="works-excel-upload-actions">
              {selectedFile && !busy && (
                <button className="secondary-button" type="button" onClick={resetSelection}>
                  Quitar archivo
                </button>
              )}
              {!isPeopleMode && (
                <a
                  className="secondary-button"
                  href="/api/works/import-spreadsheet"
                  download="legalmusic-plantilla-obras.xlsx"
                >
                  Descargar plantilla
                </a>
              )}
              <label className="primary-button works-excel-file-btn">
                {parsing ? "Leyendo…" : parsed ? "Cambiar archivo" : "Seleccionar Excel"}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void readSpreadsheet(file);
                  }}
                />
              </label>
            </div>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {peopleNotice && <p className="form-success" role="status">{peopleNotice}</p>}

          {parsed && built && (
            <>
              <div className="works-excel-meta-row">
                <div className="works-excel-summary-chips">
                  {!isPeopleMode && (
                    <>
                      <span className="status-pill status-lanzada">
                        {stats.total} {stats.total === 1 ? "obra lista" : "obras listas"}
                      </span>
                      <span className="status-pill status-en_proceso">
                        {stats.withDrive} con Drive · {stats.withoutDrive} sin Drive
                      </span>
                      <span className="status-pill status-borrador">
                        {stats.withIsrc} con ISRC · {stats.withoutIsrc} sin ISRC
                      </span>
                    </>
                  )}
                  <span className="status-pill status-en_proceso">
                    {peopleCandidates.length} {peopleCandidates.length === 1 ? "artista/persona detectada" : "artistas/personas detectadas"} · {newCandidates.length} nuevas
                  </span>
                  {!isPeopleMode && built.errors.length + editErrors.length > 0 && (
                    <span className="status-pill works-excel-warn-pill">
                      {built.errors.length + editErrors.length} con observación
                    </span>
                  )}
                </div>

                <div className="works-excel-sheet-controls">
                  {parsed.sheetNames.length > 1 && selectedFile && (
                    <label className="filter-label">
                      <span>Hoja</span>
                      <select
                        disabled={busy}
                        value={parsed.selectedSheet}
                        onChange={(event) => void readSpreadsheet(selectedFile, event.target.value)}
                      >
                        {parsed.sheetNames.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  {!parsed.detectedArtist && availableArtists.length > 0 && (
                    <label className="filter-label">
                      <span>Artista</span>
                      <select
                        disabled={busy}
                        value={selectedArtistFilter}
                        onChange={(event) => setSelectedArtistFilter(event.target.value)}
                      >
                        <option value="">Todos ({editableRows.length - removedRowIds.size})</option>
                        {availableArtists.map((artist) => (
                          <option key={artist} value={artist}>{artist}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>

              {parsed.detectedArtist && (
                <div className="works-excel-verify-banner">
                  <div>
                    <b>Doble verificación · Hoja de «{parsed.detectedArtist}»</b>
                    <small>
                      {verifySheetArtist
                        ? `Mostrando únicamente temas donde participa o produce «${parsed.detectedArtist}» (${artistVerifiedRows.length} verificados${excludedByArtistCount ? `, ${excludedByArtistCount} excluidos` : ""}).`
                        : `Verificación estricta desactivada (${artistVerifiedRows.length} filas de la hoja).`}
                    </small>
                  </div>
                  <label className="works-excel-verify-toggle">
                    <input
                      type="checkbox"
                      checked={verifySheetArtist}
                      onChange={(event) => setVerifySheetArtist(event.target.checked)}
                    />
                    <span>Solo temas de {parsed.detectedArtist}</span>
                  </label>
                </div>
              )}

              <section className="works-excel-mapping" aria-label="Asignación de columnas">
                <div className="works-excel-section-head">
                  <div>
                    <h3>Columnas detectadas</h3>
                    <small>
                      {Object.values(mapping).filter(Boolean).length} columnas emparejadas automáticamente
                      {mapping.title ? ` · Título: «${mapping.title}»` : " · Selecciona la columna de Título"}
                    </small>
                  </div>
                  <div className="works-excel-mapping-actions">
                    {mappingOpen && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setShowAllMapping((current) => !current)}
                      >
                        {showAllMapping ? "Ver solo detectadas" : `Ver los ${workImportFieldSpecs.length} campos`}
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary-button works-mapping-toggle"
                      onClick={() => setMappingOpen((current) => !current)}
                    >
                      {mappingOpen ? "Ocultar columnas" : "Ajustar columnas"}
                    </button>
                  </div>
                </div>
                {mappingOpen && (
                  <div className="works-excel-mapping-grid">
                    {displayedSpecs.map((spec) => (
                      <label key={spec.field} className="works-excel-map-field">
                        <span>{spec.label}{spec.required ? " *" : ""}</span>
                        <select
                          disabled={busy}
                          value={mapping[spec.field] ?? ""}
                          onChange={(event) => updateMapping(spec.field, event.target.value)}
                        >
                          <option value="">— Dejar en blanco —</option>
                          {parsed.headers.map((header) => (
                            <option key={header} value={header}>{header}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
              </section>

              {!mapping.title && (
                <p className="form-error" role="alert">
                  Selecciona cuál columna de tu Excel contiene el título de cada obra.
                </p>
              )}

              <section className="works-people-panel" aria-label="Artistas y personas detectados en el Excel">
                <div className="works-excel-section-head">
                  <div>
                    <h3>
                      Personas y artistas detectados ({peopleCandidates.length})
                    </h3>
                    <small>
                      {loadingExistingPeople
                        ? "Verificando directorio existente en Personas…"
                        : peopleCandidates.length === 0
                          ? "No se detectaron columnas de Participantes o Productor(es) con nombres en esta hoja."
                          : `${newCandidates.length} ${newCandidates.length === 1 ? "nueva" : "nuevas"} por agregar · ${peopleCandidates.length - newCandidates.length} ya están en Personas`}
                    </small>
                  </div>
                  {peopleCandidates.length > 0 && !isPeopleMode && (
                    <button
                      type="button"
                      className="secondary-button works-mapping-toggle"
                      onClick={() => setPeopleSectionOpen((current) => !current)}
                    >
                      {peopleSectionOpen ? "Ocultar personas" : `Revisar personas (${newCandidates.length} nuevas)`}
                    </button>
                  )}
                </div>

                {peopleCandidates.length > 0 && (peopleSectionOpen || isPeopleMode) && (
                  <>
                    <div className="works-people-toolbar">
                      <div className="works-filter-group">
                        {(
                          [
                            ["all", `Todas (${peopleCandidates.length})`],
                            ["new", `Nuevas (${newCandidates.length})`],
                            ["existing", `Ya en Personas (${peopleCandidates.length - newCandidates.length})`],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            className={`works-filter-pill ${peopleFilter === value ? "is-active" : ""}`}
                            onClick={() => setPeopleFilter(value)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="works-people-bulk-actions">
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy || newCandidates.length === 0}
                          onClick={() => setSelectedPersonKeys(new Set(newCandidates.map((item) => item.key)))}
                        >
                          Seleccionar nuevas ({newCandidates.length})
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy || selectedNewCandidates.length === 0}
                          onClick={() => setSelectedPersonKeys(new Set())}
                        >
                          Deseleccionar
                        </button>
                        {!isPeopleMode && (
                          <button
                            type="button"
                            className="secondary-button works-mapping-toggle"
                            disabled={busy || selectedNewCandidates.length === 0}
                            onClick={() => void handleAddSelectedPeopleOnly()}
                          >
                            {addingPeople
                              ? "Agregando…"
                              : `Agregar ${selectedNewCandidates.length} a Personas`}
                          </button>
                        )}
                      </div>
                    </div>

                    {filteredCandidates.length === 0 ? (
                      <p className="inline-hint">No hay personas en este filtro.</p>
                    ) : (
                      <div className="works-people-grid">
                        {filteredCandidates.map((candidate) => {
                          const existing = findExistingPerson(candidate);
                          const edit = resolvePersonEdit(candidate);
                          const checked = existing ? false : selectedPersonKeys.has(candidate.key);
                          return (
                            <article
                              key={candidate.key}
                              className={`works-person-card ${existing ? "is-existing" : checked ? "is-selected" : ""}`}
                            >
                              <div className="works-person-card-top">
                                <label className="works-person-check">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(existing) || checked}
                                    disabled={busy || Boolean(existing)}
                                    aria-label={`Agregar a ${edit.displayName} a Personas`}
                                    onChange={() => togglePersonSelected(candidate.key)}
                                  />
                                  <input
                                    className="works-cell-input works-person-name-input"
                                    value={existing ? existing.display_name : edit.displayName}
                                    disabled={busy || Boolean(existing)}
                                    maxLength={180}
                                    aria-label={`Nombre para ${candidate.displayName}`}
                                    onChange={(event) => updatePersonEdit(candidate.key, { displayName: event.target.value }, candidate)}
                                  />
                                </label>
                                <span className="works-person-tracks">
                                  {candidate.trackCount > 0 ? `${candidate.trackCount} ${candidate.trackCount === 1 ? "tema" : "temas"}` : "Hoja"}
                                </span>
                              </div>

                              <div className="works-person-card-meta">
                                {existing ? (
                                  <span className="work-meta-badge is-signed">✓ Ya está en Personas</span>
                                ) : (
                                  <>
                                    <select
                                      className="works-cell-select works-person-type-select"
                                      disabled={busy}
                                      aria-label={`Tipo para ${edit.displayName}`}
                                      value={edit.personType}
                                      onChange={(event) => updatePersonEdit(candidate.key, { personType: event.target.value as WorkPersonType }, candidate)}
                                    >
                                      {(Object.keys(personTypeLabels) as WorkPersonType[]).map((typeKey) => (
                                        <option key={typeKey} value={typeKey}>{personTypeLabels[typeKey]}</option>
                                      ))}
                                    </select>
                                    <div className="works-person-role-pills">
                                      {selectableCandidateRoles.map((roleName) => {
                                        const hasRole = edit.roles.includes(roleName);
                                        return (
                                          <button
                                            key={roleName}
                                            type="button"
                                            disabled={busy}
                                            className={`works-person-role-pill ${hasRole ? "is-active" : ""}`}
                                            onClick={() => {
                                              const nextRoles = hasRole
                                                ? edit.roles.filter((r) => r !== roleName)
                                                : [...edit.roles, roleName];
                                              updatePersonEdit(candidate.key, { roles: nextRoles }, candidate);
                                            }}
                                          >
                                            {roleName === "Productor/a musical" ? "Productor/a" : roleName}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}

                    {!isPeopleMode && artistVerifiedRows.length > 0 && (
                      <label className="works-excel-verify-toggle works-people-link-toggle">
                        <input
                          type="checkbox"
                          checked={linkCreditsOnImport}
                          disabled={busy}
                          onChange={(event) => setLinkCreditsOnImport(event.target.checked)}
                        />
                        <span>Vincular participantes y productores existentes o nuevos en los créditos de cada obra al guardar</span>
                      </label>
                    )}
                  </>
                )}
              </section>

              {!isPeopleMode && built.errors.length > 0 && (
                <div className="works-excel-errors" role="alert">
                  <b>Filas descartadas al leer el Excel ({built.errors.length})</b>
                  <ul>
                    {built.errors.slice(0, 6).map((item) => (
                      <li key={`${item.rowNumber}-${item.title}`}>
                        Fila {item.rowNumber} ({item.title}): {item.message}
                      </li>
                    ))}
                  </ul>
                  {built.errors.length > 6 && (
                    <small>Y {built.errors.length - 6} filas adicionales con incidencias.</small>
                  )}
                </div>
              )}

              {!isPeopleMode && <div className="works-excel-preview-wrap">
                <div className="works-excel-section-head">
                  <div>
                    <h3>Editar y revisar antes de guardar ({visibleRows.length} de {artistVerifiedRows.length})</h3>
                    <small>Cualquier celda vacía es editable aquí mismo. Haz clic en una celda para completarla.</small>
                  </div>
                  {built.skippedBlankRows > 0 && (
                    <small>{built.skippedBlankRows} filas vacías omitidas</small>
                  )}
                </div>

                <div className="works-filter-strip" aria-label="Separación y filtros previos a importar">
                  <div className="works-filter-group">
                    <span className="works-filter-caption">Proceso:</span>
                    {(
                      [
                        ["", `Todos (${stats.total})`],
                        ["borrador", `Borrador (${stats.byStatus.borrador})`],
                        ["en_proceso", `En proceso (${stats.byStatus.en_proceso})`],
                        ["lanzada", `Lanzada (${stats.byStatus.lanzada})`],
                        ["archivada", `Archivada (${stats.byStatus.archivada})`],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value || "all-status"}
                        type="button"
                        className={`works-filter-pill ${processFilter === value ? "is-active" : ""}`}
                        onClick={() => setProcessFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="works-filter-group">
                    <span className="works-filter-caption">Campos e ISRC:</span>
                    {(
                      [
                        ["all", "Todos"],
                        ["has_blanks", `Con vacíos (${stats.withBlanks})`],
                        ["with_isrc", `Con ISRC (${stats.withIsrc})`],
                        ["without_isrc", `Sin ISRC (${stats.withoutIsrc})`],
                        ["with_drive", `Con Drive (${stats.withDrive})`],
                        ["without_drive", `Sin Drive (${stats.withoutDrive})`],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={`works-filter-pill ${quickFilter === value ? "is-active" : ""}`}
                        onClick={() => setQuickFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleRows.length === 0 ? (
                  <p className="inline-hint">No hay filas que coincidan con este filtro. Cambia el filtro o revisa la hoja seleccionada.</p>
                ) : (
                  <>
                    <div className="works-edit-list">
                      {rowsToRender.map((row, index) => {
                        const rowError = editErrorsByRow.get(row.rowNumber);
                        const driveStatus = row.audio_drive_url?.trim()
                          ? normalizeDriveAudioUrl(row.audio_drive_url)
                          : null;
                        return (
                          <article key={row.rowNumber} className={`works-edit-card ${rowError ? "has-row-error" : ""}`}>
                            <header className="works-edit-card-head">
                              <span className="works-edit-card-index">#{index + 1} · Fila {row.rowNumber}</span>
                              <div className="works-edit-card-title-wrap">
                                <input
                                  className={`works-cell-input works-edit-title-input ${!row.title.trim() ? "is-blank" : ""}`}
                                  aria-label={`Título fila ${row.rowNumber}`}
                                  maxLength={240}
                                  value={row.title}
                                  placeholder="Título obligatorio de la obra"
                                  onChange={(event) => updateRow(row.rowNumber, { title: event.target.value })}
                                />
                                {(row.participants_text || row.producers_text) && (
                                  <small className="works-edit-card-credits">
                                    {[row.participants_text, row.producers_text ? `Prod: ${row.producers_text}` : null].filter(Boolean).join(" · ")}
                                  </small>
                                )}
                              </div>
                              <div className="works-edit-card-head-actions">
                                <label className="works-edit-status-wrap">
                                  <span>Proceso</span>
                                  <select
                                    className="works-cell-select"
                                    aria-label={`Proceso fila ${row.rowNumber}`}
                                    value={row.status}
                                    onChange={(event) => updateRow(row.rowNumber, { status: event.target.value as WorkImportStatus })}
                                  >
                                    {(Object.keys(statusLabels) as WorkImportStatus[]).map((key) => (
                                      <option key={key} value={key}>{statusLabels[key]}</option>
                                    ))}
                                  </select>
                                </label>
                                {row.raw_status && row.raw_status.toLowerCase() !== row.status && (
                                  <span className="works-edit-raw-status" title="Valor original en Excel">Excel: {row.raw_status}</span>
                                )}
                                <button
                                  type="button"
                                  className="works-row-remove"
                                  title="Quitar de esta importación"
                                  aria-label={`Quitar ${row.title || `fila ${row.rowNumber}`}`}
                                  onClick={() => removeRow(row.rowNumber)}
                                >
                                  ×
                                </button>
                              </div>
                            </header>

                            {rowError && <p className="works-cell-error" role="alert">{rowError}</p>}

                            <div className="works-edit-card-grid">
                              <label className="works-edit-field works-edit-span-2">
                                <span className="works-edit-label">
                                  Link Google Drive (audio)
                                  {driveStatus?.url ? <em className="is-ok"> · ✓ Listo</em> : !row.audio_drive_url ? <em> · En blanco</em> : null}
                                </span>
                                <input
                                  className={`works-cell-input ${!row.audio_drive_url ? "is-blank" : driveStatus?.error ? "is-invalid" : ""}`}
                                  aria-label={`Link de Drive fila ${row.rowNumber}`}
                                  value={row.audio_drive_url ?? ""}
                                  placeholder="Pega aquí https://drive.google.com/file/d/…"
                                  onChange={(event) => updateRow(row.rowNumber, { audio_drive_url: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">ISRC</span>
                                <input
                                  className={`works-cell-input works-cell-code ${!row.isrc ? "is-blank" : ""}`}
                                  aria-label={`ISRC fila ${row.rowNumber}`}
                                  maxLength={12}
                                  value={row.isrc ?? ""}
                                  placeholder="En blanco"
                                  onChange={(event) => updateRow(row.rowNumber, { isrc: event.target.value.toUpperCase() || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">ISWC</span>
                                <input
                                  className={`works-cell-input works-cell-code ${!row.iswc ? "is-blank" : ""}`}
                                  aria-label={`ISWC fila ${row.rowNumber}`}
                                  maxLength={20}
                                  value={row.iswc ?? ""}
                                  placeholder="En blanco"
                                  onChange={(event) => updateRow(row.rowNumber, { iswc: event.target.value.toUpperCase() || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">Tipo de obra</span>
                                <input
                                  className={`works-cell-input ${!row.work_type ? "is-blank" : ""}`}
                                  aria-label={`Tipo fila ${row.rowNumber}`}
                                  maxLength={80}
                                  value={row.work_type ?? ""}
                                  placeholder="Sencillo, EP, Maqueta…"
                                  onChange={(event) => updateRow(row.rowNumber, { work_type: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">Género</span>
                                <input
                                  className={`works-cell-input ${!row.genre ? "is-blank" : ""}`}
                                  aria-label={`Género fila ${row.rowNumber}`}
                                  maxLength={80}
                                  value={row.genre ?? ""}
                                  placeholder="En blanco"
                                  onChange={(event) => updateRow(row.rowNumber, { genre: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">Fecha</span>
                                <input
                                  className={`works-cell-input ${!row.release_date ? "is-blank" : ""}`}
                                  aria-label={`Fecha fila ${row.rowNumber}`}
                                  type="date"
                                  value={row.release_date ?? ""}
                                  onChange={(event) => updateRow(row.rowNumber, { release_date: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field">
                                <span className="works-edit-label">Idioma</span>
                                <input
                                  className={`works-cell-input ${!row.language ? "is-blank" : ""}`}
                                  aria-label={`Idioma fila ${row.rowNumber}`}
                                  maxLength={60}
                                  value={row.language ?? ""}
                                  placeholder="En blanco"
                                  onChange={(event) => updateRow(row.rowNumber, { language: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field works-edit-span-2">
                                <span className="works-edit-label">Título alternativo</span>
                                <input
                                  className={`works-cell-input ${!row.alternative_title ? "is-blank" : ""}`}
                                  aria-label={`Título alternativo fila ${row.rowNumber}`}
                                  maxLength={240}
                                  value={row.alternative_title ?? ""}
                                  placeholder="Versión, remix o subtítulo (opcional)"
                                  onChange={(event) => updateRow(row.rowNumber, { alternative_title: event.target.value || null })}
                                />
                              </label>

                              <label className="works-edit-field works-edit-span-2">
                                <span className="works-edit-label">Notas internas</span>
                                <input
                                  className={`works-cell-input ${!row.notes ? "is-blank" : ""}`}
                                  aria-label={`Notas fila ${row.rowNumber}`}
                                  maxLength={4000}
                                  value={row.notes ?? ""}
                                  placeholder="Observaciones o notas (en blanco)"
                                  onChange={(event) => updateRow(row.rowNumber, { notes: event.target.value || null })}
                                />
                              </label>
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    {visibleRows.length > 25 && (
                      <div className="works-excel-show-all">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setShowAllRows((current) => !current)}
                        >
                          {showAllRows ? "Mostrar primeras 25 filas" : `Mostrar y editar las ${visibleRows.length} filas`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>}
            </>
          )}
        </div>

        <div className="editor-footer wizard-footer">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          {isPeopleMode ? (
            <button
              className="primary-button"
              type="button"
              disabled={busy || selectedNewCandidates.length === 0}
              onClick={() => void handleAddSelectedPeopleOnly()}
            >
              {addingPeople
                ? "Agregando personas…"
                : selectedNewCandidates.length > 0
                  ? `Agregar ${selectedNewCandidates.length} ${selectedNewCandidates.length === 1 ? "persona" : "personas"}`
                  : "Agregar a Personas"}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              disabled={busy || artistVerifiedRows.length === 0 || !mapping.title}
              onClick={() => void confirmImport()}
            >
              {importing
                ? "Importando obras…"
                : artistVerifiedRows.length > 0
                  ? `Importar ${artistVerifiedRows.length} ${artistVerifiedRows.length === 1 ? "obra" : "obras"}${selectedNewCandidates.length > 0 ? ` y ${selectedNewCandidates.length} personas` : ""}`
                  : "Importar obras"}
            </button>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
