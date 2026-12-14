/**
 * Absences Management Page
 *
 * Features:
 * - View all absence requests (employee: own, admin: all)
 * - Filter by status, type
 * - Employee: View own requests (pending, approved, rejected)
 * - Admin: Approve/Reject requests
 * - Delete pending requests
 * - Statistics (vacation days, sick days, etc.)
 */

import { useState, useMemo } from 'react';
import { useAuthStore } from '../store/authStore';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { Umbrella, CheckCircle, XCircle, Clock, AlertCircle, Trash2, Ban } from 'lucide-react';
import {
  useAbsenceRequests,
  useApproveAbsenceRequest,
  useRejectAbsenceRequest,
  useDeleteAbsenceRequest,
  useUsers,
} from '../hooks';
import { formatDateDE } from '../utils';
import { CancelAbsenceModal } from '../components/absences/CancelAbsenceModal';
import { DeleteConfirmModal } from '../components/absences/DeleteConfirmModal';
import { AbsenceRequestForm } from '../components/absences/AbsenceRequestForm';
import { VacationTransactions } from '../components/vacation/VacationTransactions';
import type { AbsenceRequest } from '../types';

/**
 * Jahresauswahl: 'default' = Standardansicht des Servers ohne Jahr — beim Admin „Aktuell &
 * kommend" (alles, was im laufenden Jahr oder später endet, plus jeder offene Antrag), beim
 * Mitarbeiter „Alle Jahre" (eigene Anträge ohne Jahresfilter). Sonst ein bestimmtes Jahr.
 */
type YearSelection = 'default' | number;

export function AbsencesPage() {
  const { user: currentUser } = useAuthStore();
  const isAdmin = currentUser?.role === 'admin';
  const { data: users } = useUsers(isAdmin);

  const [yearFilter, setYearFilter] = useState<YearSelection>('default');
  const selectedYear = yearFilter === 'default' ? undefined : yearFilter;

  // Fetch absence requests (Admin: alle, Mitarbeiter: eigene) — im gewählten Jahr
  const { data: absenceRequests, isLoading } = useAbsenceRequests(
    isAdmin
      ? (selectedYear !== undefined ? { year: selectedYear } : undefined)
      : { userId: currentUser?.id || 0, ...(selectedYear !== undefined ? { year: selectedYear } : {}) }
  );

  // Offene Anträge IMMER über alle Jahre zählen — ein offener Antrag darf durch die
  // Jahresauswahl nie verschwinden (Fehlerbild 14.12.2026: Anträge für 2027 unsichtbar).
  const { data: allPendingRequests } = useAbsenceRequests(
    isAdmin ? { status: 'pending' } : { userId: currentUser?.id || 0, status: 'pending' }
  );

  // Mutations
  const approveRequest = useApproveAbsenceRequest();
  const rejectRequest = useRejectAbsenceRequest();
  const deleteRequest = useDeleteAbsenceRequest();

  /** „Anträge" ist die Aufgabe, „Kontoauszug" das Nachschlagewerk — deshalb der Standard. */
  const [activeTab, setActiveTab] = useState<'requests' | 'statement'>('requests');

  // Filter States
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'vacation' | 'sick' | 'overtime_comp' | 'unpaid' | 'special'>('all');
  const [userFilter, setUserFilter] = useState<number | 'all'>('all');

  // Action States
  const [processingId, setProcessingId] = useState<number | null>(null);

  // Create Absence Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // Cancel Modal State (Admin)
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [selectedAbsenceForCancel, setSelectedAbsenceForCancel] = useState<AbsenceRequest | null>(null);

  // Delete Modal State (Employee)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedAbsenceForDelete, setSelectedAbsenceForDelete] = useState<AbsenceRequest | null>(null);

  /**
   * Auswählbare Jahre: vom nächsten Jahr zurück bis zum frühesten Eintrittsjahr (Admin: aller
   * Mitarbeiter, Mitarbeiter: das eigene). Frühere Jahre können keine Anträge tragen.
   */
  const yearOptions = useMemo(() => {
    const thisYear = new Date().getFullYear();
    const hireYears = (isAdmin ? (users ?? []).map((u) => u.hireDate) : [currentUser?.hireDate])
      .filter((d): d is string => typeof d === 'string' && /^\d{4}/.test(d))
      .map((d) => Number(d.slice(0, 4)));
    const firstYear = Math.min(thisYear - 1, ...hireYears);
    const years: number[] = [];
    for (let y = thisYear + 1; y >= firstYear; y--) years.push(y);
    return years;
  }, [isAdmin, users, currentUser?.hireDate]);

  // Filter
  const filteredRequests = useMemo(() => {
    if (!absenceRequests || !currentUser) return [];

    let filtered = [...absenceRequests];

    // Filter by status
    if (statusFilter !== 'all') {
      filtered = filtered.filter(r => r.status === statusFilter);
    }

    // Filter by type
    if (typeFilter !== 'all') {
      filtered = filtered.filter(r => r.type === typeFilter);
    }

    // Filter by user (admin only)
    if (isAdmin && userFilter !== 'all') {
      filtered = filtered.filter(r => r.userId === userFilter);
    }

    // Sort by date (newest first)
    filtered.sort((a, b) => {
      const dateA = new Date(a.startDate).getTime();
      const dateB = new Date(b.startDate).getTime();
      return dateB - dateA;
    });

    return filtered;
  }, [absenceRequests, statusFilter, typeFilter, userFilter, isAdmin, currentUser]);

  // Statistics — Gesamt/Genehmigt/Abgelehnt im gewählten Jahr, Ausstehend über alle Jahre
  const stats = useMemo(() => {
    const own = (list: AbsenceRequest[] | undefined) =>
      (list ?? []).filter((r) => isAdmin || r.userId === currentUser?.id);
    const relevantRequests = own(absenceRequests);
    const pendingInView = relevantRequests.filter(r => r.status === 'pending').length;
    const pendingAll = allPendingRequests !== undefined ? own(allPendingRequests).length : pendingInView;

    return {
      total: relevantRequests.length,
      pending: pendingAll,
      pendingOutsideView: Math.max(0, pendingAll - pendingInView),
      approved: relevantRequests.filter(r => r.status === 'approved').length,
      rejected: relevantRequests.filter(r => r.status === 'rejected').length,
    };
  }, [absenceRequests, allPendingRequests, isAdmin, currentUser?.id]);

  if (!currentUser) return null;

  const handleApprove = async (requestId: number) => {
    setProcessingId(requestId);
    try {
      await approveRequest.mutateAsync({
        id: requestId,
        data: { approvedBy: currentUser.id },
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (requestId: number) => {
    const reason = prompt('Grund für Ablehnung:');
    if (!reason) return;

    setProcessingId(requestId);
    try {
      await rejectRequest.mutateAsync({
        id: requestId,
        data: { rejectedBy: currentUser.id, reason },
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteClick = (request: AbsenceRequest) => {
    setSelectedAbsenceForDelete(request);
    setDeleteModalOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!selectedAbsenceForDelete) return;

    try {
      await deleteRequest.mutateAsync(selectedAbsenceForDelete.id);

      // Close modal
      setDeleteModalOpen(false);
      setSelectedAbsenceForDelete(null);
    } catch {
      // Fehler meldet der Hook per Toast
    }
  };

  const handleCancelClick = (request: AbsenceRequest) => {
    setSelectedAbsenceForCancel(request);
    setCancelModalOpen(true);
  };

  const handleCancelConfirm = async (reason: string) => {
    if (!selectedAbsenceForCancel) return;

    try {
      // ✅ FIX: Use rejectRequest instead of deleteRequest
      // This sets status='rejected' instead of deleting the record
      // → Maintains audit trail and allows re-approval if needed
      // F-7 / D-09 (Weg A): sourceStatus:'approved' laesst die Erfolgsmeldung „storniert"
      // statt „abgelehnt" zeigen. Die Datenbank speichert weiterhin status='rejected' — ein
      // eigener Zustand 'cancelled' waere Weg B und ist eine noch offene fachliche
      // Entscheidung des Anwenders (UAT-Punkt), keine Aenderung dieses Plans.
      await rejectRequest.mutateAsync({
        id: selectedAbsenceForCancel.id,
        data: {
          rejectedBy: currentUser.id,
          reason: reason,
          sourceStatus: 'approved',
        }
      });
      // Close modal
      setCancelModalOpen(false);
      setSelectedAbsenceForCancel(null);
    } catch {
      // Fehler meldet der Hook per Toast
    }
  };

  const getUserName = (userId: number): string => {
    const user = users?.find(u => u.id === userId);
    return user ? `${user.firstName} ${user.lastName}` : 'Unbekannt';
  };

  const getTypeLabel = (type: string): string => {
    switch (type) {
      case 'vacation': return 'Urlaub';
      case 'sick': return 'Krankmeldung';
      case 'overtime_comp': return 'Überstundenausgleich';
      case 'unpaid': return 'Unbezahlter Urlaub';
      case 'special': return 'Sonderurlaub';
      default: return type;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return (
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400 flex items-center">
            <Clock className="w-3 h-3 mr-1" />
            Ausstehend
          </span>
        );
      case 'approved':
        return (
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400 flex items-center">
            <CheckCircle className="w-3 h-3 mr-1" />
            Genehmigt
          </span>
        );
      case 'rejected':
        return (
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400 flex items-center">
            <XCircle className="w-3 h-3 mr-1" />
            Abgelehnt
          </span>
        );
      default:
        return status;
    }
  };

  const clearFilters = () => {
    setStatusFilter('all');
    setTypeFilter('all');
    setUserFilter('all');
    setYearFilter('default');
  };

  const hasActiveFilter =
    statusFilter !== 'all' || typeFilter !== 'all' || userFilter !== 'all' || yearFilter !== 'default';

  /** Farbe des Art-Etiketts in der Liste — Sonderurlaub bewusst nicht wie Überstundenausgleich. */
  const getTypeBadgeClass = (type: string): string => {
    switch (type) {
      case 'vacation': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-blue-400';
      case 'sick': return 'bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400';
      case 'special': return 'bg-teal-100 text-teal-800 dark:bg-teal-900/20 dark:text-teal-400';
      case 'unpaid': return 'bg-orange-100 text-orange-800 dark:bg-orange-900/20 dark:text-orange-400';
      default: return 'bg-purple-100 text-purple-800 dark:bg-purple-900/20 dark:text-purple-400';
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page Header */}
        <div className="mb-8 flex justify-between items-start">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
              {currentUser.role === 'admin' ? 'Abwesenheiten (Alle Mitarbeiter)' : 'Meine Abwesenheiten'}
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              {currentUser.role === 'admin'
                ? 'Übersicht aller Abwesenheitsanträge'
                : 'Übersicht aller eigenen Urlaubs- und Krankmeldungen'}
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => setCreateModalOpen(true)}
          >
            + Neuer Antrag
          </Button>
        </div>

        {/* Statistics Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
                    Gesamt
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                    {stats.total}
                  </p>
                </div>
                <div className="bg-blue-100 dark:bg-blue-900/20 p-3 rounded-lg">
                  <Umbrella className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
                    Ausstehend
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                    {stats.pending}
                  </p>
                </div>
                <div className="bg-yellow-100 dark:bg-yellow-900/20 p-3 rounded-lg">
                  <Clock className="w-6 h-6 text-yellow-600 dark:text-yellow-400" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
                    Genehmigt
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                    {stats.approved}
                  </p>
                </div>
                <div className="bg-green-100 dark:bg-green-900/20 p-3 rounded-lg">
                  <CheckCircle className="w-6 h-6 text-green-600 dark:text-green-400" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
                    Abgelehnt
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">
                    {stats.rejected}
                  </p>
                </div>
                <div className="bg-red-100 dark:bg-red-900/20 p-3 rounded-lg">
                  <XCircle className="w-6 h-6 text-red-600 dark:text-red-400" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/*
          Zwei Aufgaben, ein Thema: Anträge stellen und verwalten (das, weswegen man diese
          Seite aufruft) gegenüber der Historie des Urlaubskontos (Nachlesen, warum der
          Saldo so aussieht). Vorher stand der Kontoauszug über dem Filter und schob die
          Antragsliste nach unten — die Seite öffnete mit der Vergangenheit statt mit der
          Aufgabe. Als Tabs bleibt beides unter „Abwesenheiten", die Sidebar wächst nicht
          um einen achten Eintrag, und der Auszug bekommt die volle Höhe.
        */}
        <div className="mb-8 border-b border-gray-200 dark:border-gray-700">
          <nav className="-mb-px flex gap-6" aria-label="Bereiche">
            {([
              ['requests', `Anträge (${filteredRequests.length})`],
              ['statement', 'Kontoauszug'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                aria-current={activeTab === key ? 'page' : undefined}
                className={`border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
                  activeTab === key
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        {activeTab === 'statement' && <VacationTransactions showYearSelector />}

        {activeTab === 'requests' && (
          <>
        {/* Filters */}
        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Filter</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
              {/* Year Filter */}
              <Select
                value={String(yearFilter)}
                onChange={(e) => setYearFilter(e.target.value === 'default' ? 'default' : Number(e.target.value))}
                options={[
                  { value: 'default', label: isAdmin ? 'Aktuell & kommend' : 'Alle Jahre' },
                  ...yearOptions.map((y) => ({ value: String(y), label: String(y) })),
                ]}
              />

              {/* Status Filter */}
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                options={[
                  { value: 'all', label: 'Alle Status' },
                  { value: 'pending', label: 'Nur Ausstehend' },
                  { value: 'approved', label: 'Nur Genehmigt' },
                  { value: 'rejected', label: 'Nur Abgelehnt' },
                ]}
              />

              {/* Type Filter */}
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                options={[
                  { value: 'all', label: 'Alle Arten' },
                  { value: 'vacation', label: 'Nur Urlaub' },
                  { value: 'sick', label: 'Nur Krankheit' },
                  { value: 'overtime_comp', label: 'Nur Überstundenausgleich' },
                  { value: 'unpaid', label: 'Nur unbezahlter Urlaub' },
                  { value: 'special', label: 'Nur Sonderurlaub' },
                ]}
              />

              {/* User Filter (Admin only) */}
              {isAdmin && (
                <Select
                  value={String(userFilter)}
                  onChange={(e) => setUserFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  options={[
                    { value: 'all', label: 'Alle Mitarbeiter' },
                    ...(users?.map(u => ({ value: String(u.id), label: `${u.firstName} ${u.lastName}` })) || []),
                  ]}
                />
              )}
            </div>

            {hasActiveFilter && (
              <div className="mt-4">
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Filter zurücksetzen
                </Button>
              </div>
            )}

            {/* Offene Anträge außerhalb des gewählten Jahres — nie still verschwinden lassen */}
            {stats.pendingOutsideView > 0 && (
              <div className="mt-4 p-3 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-sm text-yellow-900 dark:text-yellow-200 flex items-center">
                  <Clock className="w-4 h-4 mr-2 flex-shrink-0" />
                  {stats.pendingOutsideView === 1
                    ? '1 offener Antrag liegt außerhalb des gewählten Jahres.'
                    : `${stats.pendingOutsideView} offene Anträge liegen außerhalb des gewählten Jahres.`}
                </p>
                <Button variant="ghost" size="sm" onClick={() => { setYearFilter('default'); setStatusFilter('pending'); }}>
                  Offene Anträge anzeigen
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Requests Table */}
        <Card>
          <CardHeader>
            <CardTitle>
              Abwesenheitsanträge ({filteredRequests.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex justify-center py-12">
                <LoadingSpinner size="lg" />
              </div>
            ) : filteredRequests.length > 0 ? (
              <div className="space-y-4">
                {filteredRequests.map((request) => {
                  return (
                    <div
                      key={request.id}
                      className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-750 transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center space-x-3 mb-2">
                            {currentUser.role === 'admin' && (
                              <span className="font-semibold text-gray-900 dark:text-gray-100">
                                {getUserName(request.userId)}
                              </span>
                            )}
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${getTypeBadgeClass(request.type)}`}>
                            {getTypeLabel(request.type)}
                          </span>
                          {getStatusBadge(request.status)}
                        </div>

                        <div className="text-sm text-gray-700 dark:text-gray-300 mb-1">
                          <strong>{formatDateDE(request.startDate)}</strong> bis{' '}
                          <strong>{formatDateDE(request.endDate)}</strong>
                          <span className="text-gray-500 dark:text-gray-400 ml-2">
                            ({request.days || request.daysRequired || 0} Tage)
                          </span>
                        </div>

                        {request.reason && (
                          <div className="text-sm text-gray-600 dark:text-gray-400 italic mt-2">
                            {request.type === 'special' && <span className="not-italic font-medium">Bemerkung: </span>}
                            "{request.reason}"
                          </div>
                        )}

                        {request.type === 'special' && request.status === 'approved' && request.approvedBy !== null && (
                          <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                            Vergeben von {getUserName(request.approvedBy)}
                            {request.approvedAt && ` am ${new Date(`${request.approvedAt.replace(' ', 'T')}Z`).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' })}`}
                            {' · bezahlt, kein Abzug vom Urlaubskonto'}
                          </div>
                        )}

                        {request.status === 'rejected' && request.adminNote && (
                          <div className="mt-2 p-2 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded">
                            <p className="text-sm text-red-800 dark:text-red-200 flex items-center">
                              <AlertCircle className="w-4 h-4 mr-1" />
                              <strong>Ablehnungsgrund:</strong> {request.adminNote}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex space-x-2 ml-4">
                        {currentUser.role === 'admin' && request.status === 'pending' && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => handleApprove(request.id)}
                              disabled={processingId === request.id}
                            >
                              {processingId === request.id ? (
                                <LoadingSpinner size="sm" />
                              ) : (
                                'Genehmigen'
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => handleReject(request.id)}
                              disabled={processingId === request.id}
                            >
                              Ablehnen
                            </Button>
                          </>
                        )}

                        {currentUser.role === 'admin' && request.status === 'approved' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => handleCancelClick(request)}
                            disabled={rejectRequest.isPending || deleteRequest.isPending}
                          >
                            <Ban className="w-4 h-4 mr-1" />
                            Stornieren
                          </Button>
                        )}

                        {/* Mitarbeiter: eigenen offenen Antrag löschen */}
                        {(() => {
                          const shouldShowButton = currentUser.role === 'employee' && request.status === 'pending';

                          return shouldShowButton ? (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => handleDeleteClick(request)}
                              disabled={deleteRequest.isPending}
                            >
                              <Trash2 className="w-4 h-4 mr-1" />
                              Löschen
                            </Button>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            ) : (
              <div className="text-center py-12">
                <Umbrella className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-600 dark:text-gray-400">
                  Keine Abwesenheitsanträge gefunden
                </p>
                {hasActiveFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-4"
                    onClick={clearFilters}
                  >
                    Filter zurücksetzen
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
          </>
        )}
      </main>

      {/* Cancel Absence Modal (Admin) */}
      {selectedAbsenceForCancel && (
        <CancelAbsenceModal
          isOpen={cancelModalOpen}
          onClose={() => {
            setCancelModalOpen(false);
            setSelectedAbsenceForCancel(null);
          }}
          onConfirm={handleCancelConfirm}
          absenceInfo={{
            userName: getUserName(selectedAbsenceForCancel.userId),
            type: getTypeLabel(selectedAbsenceForCancel.type),
            startDate: formatDateDE(selectedAbsenceForCancel.startDate),
            endDate: formatDateDE(selectedAbsenceForCancel.endDate),
          }}
          isLoading={deleteRequest.isPending}
        />
      )}

      {/* Delete Absence Modal (Employee) */}
      {selectedAbsenceForDelete && (
        <DeleteConfirmModal
          isOpen={deleteModalOpen}
          onClose={() => {
            setDeleteModalOpen(false);
            setSelectedAbsenceForDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          absenceInfo={{
            type: getTypeLabel(selectedAbsenceForDelete.type),
            startDate: formatDateDE(selectedAbsenceForDelete.startDate),
            endDate: formatDateDE(selectedAbsenceForDelete.endDate),
          }}
          isLoading={deleteRequest.isPending}
        />
      )}

      {/* Create Absence Request Modal */}
      <AbsenceRequestForm
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
      />
    </div>
  );
}
