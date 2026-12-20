import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpDown,
  BadgeCheck,
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Columns3,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe2,
  IdCard,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  MASTER_HR_EMPLOYEES_SEED,
  MASTER_HR_TEMP_IDS_SEED,
} from '../data/masterHrSeed';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  exportMasterHREmployeesToExcel,
  exportMasterHRTempIdsToExcel,
} from '../services/excelService';
import {
  STANDARD_MASTER_DATA_CATALOG,
  createMasterHREmployeeRecord,
  createMasterHRTempIdRecord,
  deleteMasterHREmployeeRecord,
  deleteMasterHRTempIdRecord,
  seedMasterHREmployeesBaseline,
  seedMasterHRTempIdsBaseline,
  updateMasterHREmployeeRecord,
  updateMasterHRTempIdRecord,
} from '../services/firestoreService';
import {
  deriveMasterHRAgentFromVisa,
  EMPTY_MASTER_HR_EMPLOYEE_FIELDS,
  EMPTY_MASTER_HR_TEMP_ID_FIELDS,
  type MasterHREmployeeBaseFields,
  type MasterHREmployeeRecord,
  type MasterHRTempIdBaseFields,
  type MasterHRTempIdRecord,
} from '../types/mobilization';
import {
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import {
  computeProbationAlerts,
  formatSentTimestamp,
} from '../utils/probationReminders';
import { ProbationRemindersModal } from './ProbationRemindersModal';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
import { SmartDroplistControl } from './SmartDroplistControl';

export type MasterHRSubTab = 'all_employees' | 'temporary_id';

type EmployeeColumnGroup = 'all' | 'core' | 'contact' | 'iqama';
type TempIdColumnGroup = 'all' | 'core' | 'contact';

interface MasterHRRecordModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

const EMP_COLUMN_DEFS: Array<{
  key: keyof MasterHREmployeeBaseFields;
  label: string;
  group: Exclude<EmployeeColumnGroup, 'all'>;
  mono?: boolean;
  secret?: boolean;
}> = [
  { key: 'srNo', label: 'Sr.', group: 'core', mono: true },
  { key: 'name', label: 'Name', group: 'core' },
  { key: 'department', label: 'Department', group: 'core' },
  { key: 'position', label: 'Position', group: 'core' },
  { key: 'badgeNo', label: 'Badge No.', group: 'core', mono: true },
  { key: 'location', label: 'Location', group: 'core' },
  { key: 'doj', label: 'DOJ', group: 'core', mono: true },
  { key: 'nationality', label: 'Nationality', group: 'core' },
  { key: 'saltNumber', label: 'SALT Number', group: 'core', mono: true },
  { key: 'agent', label: 'Agent', group: 'core' },
  { key: 'visa', label: 'Visa', group: 'iqama' },
  { key: 'visaNumber', label: 'Visa Number', group: 'iqama', mono: true },
  { key: 'contractor', label: 'Contractor', group: 'core' },
  { key: 'contractorDesc', label: 'Contractor Desc', group: 'core' },
  { key: 'mobileNumber', label: 'Mobile Number', group: 'contact', mono: true },
  { key: 'countryNumber', label: 'Candidate Country Number', group: 'contact', mono: true },
  { key: 'ksaNumber', label: 'KSA Number', group: 'contact', mono: true },
  { key: 'email', label: 'Email', group: 'contact' },
  { key: 'companyEmail', label: 'Company Email', group: 'contact' },
  { key: 'temporaryPassword', label: 'Temporary Password', group: 'contact', mono: true, secret: true },
  { key: 'manager', label: 'Manager', group: 'contact' },
  { key: 'costCenter', label: 'Cost Center', group: 'contact', mono: true },
  { key: 'managerEmail', label: 'Manager Email', group: 'contact' },
  { key: 'iqamaNumber', label: 'Iqama Number', group: 'iqama', mono: true },
  { key: 'iqamaProfession', label: 'Iqama Profession', group: 'iqama' },
  { key: 'iqamaExpiryDate', label: 'Iqama Expiry date', group: 'iqama', mono: true },
  { key: 'address', label: 'Address', group: 'iqama' },
  { key: 'shortAddress', label: 'Short Address', group: 'iqama', mono: true },
  { key: 'remarks', label: 'Remarks', group: 'iqama' },
];

const TEMP_COLUMN_DEFS: Array<{
  key: keyof MasterHRTempIdBaseFields;
  label: string;
  group: Exclude<TempIdColumnGroup, 'all'>;
  mono?: boolean;
  secret?: boolean;
}> = [
  { key: 'srNo', label: 'Sr.', group: 'core', mono: true },
  { key: 'name', label: 'Name', group: 'core' },
  { key: 'department', label: 'Department', group: 'core' },
  { key: 'position', label: 'Position', group: 'core' },
  { key: 'badgeNo', label: 'Badge No.', group: 'core', mono: true },
  { key: 'project', label: 'Project', group: 'core' },
  { key: 'dojArrivalDate', label: 'DOJ/ARRIVAL DATE', group: 'core', mono: true },
  { key: 'nationality', label: 'Nationality', group: 'core' },
  { key: 'contractor', label: 'Contractor', group: 'core' },
  { key: 'contactNumber', label: 'Contact Number', group: 'contact', mono: true },
  { key: 'email', label: 'Email', group: 'contact' },
  { key: 'companyEmail', label: 'Company Email', group: 'contact' },
  { key: 'temporaryPassword', label: 'Temporary Password', group: 'contact', mono: true, secret: true },
  { key: 'manager', label: 'Manager', group: 'contact' },
  { key: 'costCenter', label: 'Cost Center', group: 'contact', mono: true },
  { key: 'managerEmail', label: 'Manager Email', group: 'contact' },
];

export function MasterHRRecordModule({
  initialSelectedId,
  onClearInitialSelection,
}: MasterHRRecordModuleProps) {
  const {
    masterHrEmployees,
    masterHrTempIds,
    departmentDirectory,
    getDropdownOptions,
    resolveAssignedSalt,
    profile,
    permissions,
    notify,
  } = useAppData();

  const [subTab, setSubTab] = useState<MasterHRSubTab>('all_employees');

  // Shared search & pagination state
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [nationalityFilter, setNationalityFilter] = useState('');
  const [contractorFilter, setContractorFilter] = useState('');
  const [extraFilter, setExtraFilter] = useState(''); // Location (Employees) or Project (Temp ID)
  const [agentFilter, setAgentFilter] = useState('');
  const [empColGroup, setEmpColGroup] = useState<EmployeeColumnGroup>('all');
  const [tempColGroup, setTempColGroup] = useState<TempIdColumnGroup>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [pageSize, setPageSize] = useState<number>(100);
  const [page, setPage] = useState<number>(1);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});

  // Sync baseline & modals
  const [syncingBaseline, setSyncingBaseline] = useState(false);
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<MasterHREmployeeRecord | null>(null);
  const [empForm, setEmpForm] = useState<MasterHREmployeeBaseFields>(
    EMPTY_MASTER_HR_EMPLOYEE_FIELDS
  );

  const [tempModalOpen, setTempModalOpen] = useState(false);
  const [editingTemp, setEditingTemp] = useState<MasterHRTempIdRecord | null>(null);
  const [tempForm, setTempForm] = useState<MasterHRTempIdBaseFields>(
    EMPTY_MASTER_HR_TEMP_ID_FIELDS
  );

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'emp'; record: MasterHREmployeeRecord }
    | { kind: 'temp'; record: MasterHRTempIdRecord }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const [probationModalOpen, setProbationModalOpen] = useState(false);

  const isEmpBaseline = masterHrEmployees.length === 0;
  const isTempBaseline = masterHrTempIds.length === 0;

  const activeEmployees: MasterHREmployeeRecord[] = useMemo(() => {
    const base =
      masterHrEmployees.length > 0
        ? masterHrEmployees.map((row) => ({
            ...row,
            saltNumber: resolveAssignedSalt(row.name) || row.saltNumber,
            agent: row.agent || deriveMasterHRAgentFromVisa(row.visa),
          }))
        : MASTER_HR_EMPLOYEES_SEED.map((row) => ({
            ...row,
            saltNumber: resolveAssignedSalt(row.name) || row.saltNumber,
            agent: row.agent || deriveMasterHRAgentFromVisa(row.visa),
            id: `mhemp_${String(row.rowOrder).padStart(5, '0')}`,
            createdBy: profile?.uid || 'baseline',
            updatedBy: profile?.uid || 'baseline',
            createdAt: '',
            updatedAt: '',
          }));
    return base.sort((a, b) =>
      sortOrder === 'newest' ? b.rowOrder - a.rowOrder : a.rowOrder - b.rowOrder
    );
  }, [masterHrEmployees, profile?.uid, sortOrder, resolveAssignedSalt]);

  const probationSummary = useMemo(
    () => computeProbationAlerts(activeEmployees),
    [activeEmployees]
  );

  const resolvedEmpSalt = useMemo(() => {
    const matched = resolveAssignedSalt(empForm.name);
    if (matched) return matched;
    const sameOriginal =
      editingEmp &&
      empForm.name.trim().toLowerCase() === editingEmp.name.trim().toLowerCase();
    return sameOriginal ? editingEmp.saltNumber : '';
  }, [resolveAssignedSalt, empForm.name, editingEmp]);

  const activeTempIds: MasterHRTempIdRecord[] = useMemo(() => {
    const base =
      masterHrTempIds.length > 0
        ? [...masterHrTempIds]
        : MASTER_HR_TEMP_IDS_SEED.map((row) => ({
            ...row,
            id: `mhtemp_${String(row.rowOrder).padStart(5, '0')}`,
            createdBy: profile?.uid || 'baseline',
            updatedBy: profile?.uid || 'baseline',
            createdAt: '',
            updatedAt: '',
          }));
    return base.sort((a, b) =>
      sortOrder === 'newest' ? b.rowOrder - a.rowOrder : a.rowOrder - b.rowOrder
    );
  }, [masterHrTempIds, profile?.uid, sortOrder]);

  // Handle quick selection from global search
  useEffect(() => {
    if (!initialSelectedId) return;
    if (initialSelectedId === '__probation_alerts__') {
      setSubTab('all_employees');
      setProbationModalOpen(true);
      onClearInitialSelection?.();
      return;
    }
    const empMatch = activeEmployees.find((r) => r.id === initialSelectedId);
    if (empMatch) {
      setSubTab('all_employees');
      openEditEmpModal(empMatch);
      onClearInitialSelection?.();
      return;
    }
    const tempMatch = activeTempIds.find((r) => r.id === initialSelectedId);
    if (tempMatch) {
      setSubTab('temporary_id');
      openEditTempModal(tempMatch);
      onClearInitialSelection?.();
      return;
    }
    onClearInitialSelection?.();
  }, [initialSelectedId, activeEmployees, activeTempIds, onClearInitialSelection]);

  // Reset filters & page when switching between All Employees and Temporary ID
  function handleSwitchTab(next: MasterHRSubTab) {
    if (next === subTab) return;
    setSubTab(next);
    setDeptFilter('');
    setNationalityFilter('');
    setContractorFilter('');
    setExtraFilter('');
    setAgentFilter('');
    setPage(1);
  }

  // Faceted options for active sub-tab
  const empFilterOptions = useMemo(() => {
    const depts = new Set<string>();
    const nats = new Set<string>();
    const contractors = new Set<string>();
    const locations = new Set<string>();
    const agents = new Set<string>();

    for (const r of activeEmployees) {
      if (r.department.trim()) depts.add(r.department.trim());
      if (r.nationality.trim()) nats.add(r.nationality.trim());
      if (r.contractor.trim()) contractors.add(r.contractor.trim());
      if (r.location.trim()) locations.add(r.location.trim());
      if (r.agent.trim()) agents.add(r.agent.trim());
    }
    return {
      depts: Array.from(depts).sort((a, b) => a.localeCompare(b)),
      nats: Array.from(nats).sort((a, b) => a.localeCompare(b)),
      contractors: Array.from(contractors).sort((a, b) => a.localeCompare(b)),
      locations: Array.from(locations).sort((a, b) => a.localeCompare(b)),
      agents: Array.from(agents).sort((a, b) => a.localeCompare(b)),
    };
  }, [activeEmployees]);

  const directoryDepartmentNames = useMemo(() => {
    const source =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return source.map((d) => d.department);
  }, [departmentDirectory]);

  const modalOptions = useMemo(
    () => ({
      department: mergeUniqueDropdownOptions(directoryDepartmentNames),
      position: mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        activeEmployees.map((r) => r.position),
        activeTempIds.map((r) => r.position),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
      location: mergeUniqueDropdownOptions(activeEmployees.map((r) => r.location)),
      nationality: mergeUniqueDropdownOptions(
        getDropdownOptions('nationalities'),
        activeEmployees.map((r) => r.nationality),
        activeTempIds.map((r) => r.nationality),
        STANDARD_MASTER_DATA_CATALOG.nationalities
      ),
      agent: mergeUniqueDropdownOptions(
        getDropdownOptions('processing_agents'),
        activeEmployees.map((r) => r.agent),
        STANDARD_MASTER_DATA_CATALOG.processing_agents
      ),
      visa: mergeUniqueDropdownOptions(activeEmployees.map((r) => r.visa)),
      contractor: mergeUniqueDropdownOptions(
        activeEmployees.map((r) => r.contractor),
        activeTempIds.map((r) => r.contractor)
      ),
      contractorDesc: mergeUniqueDropdownOptions(
        activeEmployees.map((r) => r.contractorDesc)
      ),
      manager: mergeUniqueDropdownOptions(
        activeEmployees.map((r) => r.manager),
        activeTempIds.map((r) => r.manager)
      ),
      iqamaProfession: mergeUniqueDropdownOptions(
        activeEmployees.map((r) => r.iqamaProfession)
      ),
      project: mergeUniqueDropdownOptions(
        getDropdownOptions('projects'),
        activeTempIds.map((r) => r.project),
        STANDARD_MASTER_DATA_CATALOG.projects
      ),
    }),
    [activeEmployees, activeTempIds, directoryDepartmentNames, getDropdownOptions]
  );

  const tempFilterOptions = useMemo(() => {
    const depts = new Set<string>();
    const nats = new Set<string>();
    const contractors = new Set<string>();
    const projects = new Set<string>();

    for (const r of activeTempIds) {
      if (r.department.trim()) depts.add(r.department.trim());
      if (r.nationality.trim()) nats.add(r.nationality.trim());
      if (r.contractor.trim()) contractors.add(r.contractor.trim());
      if (r.project.trim()) projects.add(r.project.trim());
    }
    return {
      depts: Array.from(depts).sort((a, b) => a.localeCompare(b)),
      nats: Array.from(nats).sort((a, b) => a.localeCompare(b)),
      contractors: Array.from(contractors).sort((a, b) => a.localeCompare(b)),
      projects: Array.from(projects).sort((a, b) => a.localeCompare(b)),
    };
  }, [activeTempIds]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeEmployees.filter((r) => {
      if (deptFilter && r.department.trim() !== deptFilter) return false;
      if (nationalityFilter && r.nationality.trim() !== nationalityFilter) return false;
      if (contractorFilter && r.contractor.trim() !== contractorFilter) return false;
      if (extraFilter && r.location.trim() !== extraFilter) return false;
      if (agentFilter && r.agent.trim() !== agentFilter) return false;
      if (!q) return true;
      const haystack = [
        r.srNo,
        r.name,
        r.department,
        r.position,
        r.badgeNo,
        r.location,
        r.nationality,
        r.saltNumber,
        r.agent,
        r.visa,
        r.visaNumber,
        r.contractor,
        r.contractorDesc,
        r.mobileNumber,
        r.countryNumber,
        r.ksaNumber,
        r.email,
        r.companyEmail,
        r.manager,
        r.costCenter,
        r.iqamaNumber,
        r.iqamaProfession,
        r.address,
        r.shortAddress,
        r.remarks,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeEmployees, search, deptFilter, nationalityFilter, contractorFilter, extraFilter, agentFilter]);

  const filteredTempIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeTempIds.filter((r) => {
      if (deptFilter && r.department.trim() !== deptFilter) return false;
      if (nationalityFilter && r.nationality.trim() !== nationalityFilter) return false;
      if (contractorFilter && r.contractor.trim() !== contractorFilter) return false;
      if (extraFilter && r.project.trim() !== extraFilter) return false;
      if (!q) return true;
      const haystack = [
        r.srNo,
        r.name,
        r.department,
        r.position,
        r.badgeNo,
        r.project,
        r.dojArrivalDate,
        r.nationality,
        r.contractor,
        r.contactNumber,
        r.email,
        r.companyEmail,
        r.manager,
        r.costCenter,
        r.managerEmail,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeTempIds, search, deptFilter, nationalityFilter, contractorFilter, extraFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, deptFilter, nationalityFilter, contractorFilter, extraFilter, agentFilter, pageSize, subTab, sortOrder]);

  const currentCount =
    subTab === 'all_employees' ? filteredEmployees.length : filteredTempIds.length;
  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(currentCount / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedEmployees = useMemo(() => {
    if (pageSize === 0) return filteredEmployees;
    const start = (safePage - 1) * pageSize;
    return filteredEmployees.slice(start, start + pageSize);
  }, [filteredEmployees, safePage, pageSize]);

  const pagedTempIds = useMemo(() => {
    if (pageSize === 0) return filteredTempIds;
    const start = (safePage - 1) * pageSize;
    return filteredTempIds.slice(start, start + pageSize);
  }, [filteredTempIds, safePage, pageSize]);

  const kpis = useMemo(() => {
    if (subTab === 'all_employees') {
      const depts = new Set<string>();
      const nats = new Set<string>();
      let saudiCount = 0;
      let contractorCount = 0;
      for (const r of activeEmployees) {
        if (r.department.trim()) depts.add(r.department.trim());
        if (r.nationality.trim()) nats.add(r.nationality.trim());
        if (r.nationality.trim().toLowerCase() === 'saudi') saudiCount += 1;
        if (r.contractor.trim().toLowerCase().includes('contractor')) contractorCount += 1;
      }
      return {
        total: activeEmployees.length,
        depts: depts.size,
        nats: nats.size,
        fourthLabel: 'Saudi Nationals',
        fourthValue: saudiCount,
        contractorCount,
      };
    }

    const depts = new Set<string>();
    const nats = new Set<string>();
    const projects = new Set<string>();
    let subContractorCount = 0;
    for (const r of activeTempIds) {
      if (r.department.trim()) depts.add(r.department.trim());
      if (r.nationality.trim()) nats.add(r.nationality.trim());
      if (r.project.trim()) projects.add(r.project.trim());
      if (r.contractor.trim().toLowerCase().includes('contractor')) subContractorCount += 1;
    }
    return {
      total: activeTempIds.length,
      depts: depts.size,
      nats: nats.size,
      fourthLabel: 'Active Projects',
      fourthValue: projects.size,
      contractorCount: subContractorCount,
    };
  }, [subTab, activeEmployees, activeTempIds]);

  const visibleEmpColumns = useMemo(() => {
    if (empColGroup === 'all') return EMP_COLUMN_DEFS;
    return EMP_COLUMN_DEFS.filter((c) => c.group === empColGroup || c.key === 'srNo' || c.key === 'name' || c.key === 'badgeNo');
  }, [empColGroup]);

  const visibleTempColumns = useMemo(() => {
    if (tempColGroup === 'all') return TEMP_COLUMN_DEFS;
    return TEMP_COLUMN_DEFS.filter((c) => c.group === tempColGroup || c.key === 'srNo' || c.key === 'name' || c.key === 'badgeNo');
  }, [tempColGroup]);

  function toggleRevealPassword(rowId: string) {
    setRevealedPasswords((prev) => ({ ...prev, [rowId]: !prev[rowId] }));
  }

  function openAddModal() {
    if (subTab === 'all_employees') {
      const nextOrder = activeEmployees.reduce((m, r) => Math.max(m, r.rowOrder), 0) + 1;
      const maxSr = activeEmployees.reduce((m, r) => {
        const n = Number(r.srNo.trim());
        return Number.isFinite(n) && n > m ? n : m;
      }, 0);
      setEditingEmp(null);
      setEmpForm({
        ...EMPTY_MASTER_HR_EMPLOYEE_FIELDS,
        rowOrder: nextOrder,
        srNo: String(maxSr + 1),
        department: deptFilter || '',
        nationality: nationalityFilter || '',
      });
      setEmpModalOpen(true);
    } else {
      const nextOrder = activeTempIds.reduce((m, r) => Math.max(m, r.rowOrder), 0) + 1;
      const maxSr = activeTempIds.reduce((m, r) => {
        const n = Number(r.srNo.trim());
        return Number.isFinite(n) && n > m ? n : m;
      }, 0);
      setEditingTemp(null);
      setTempForm({
        ...EMPTY_MASTER_HR_TEMP_ID_FIELDS,
        rowOrder: nextOrder,
        srNo: String(maxSr + 1),
        department: deptFilter || '',
        nationality: nationalityFilter || '',
      });
      setTempModalOpen(true);
    }
  }

  function openEditEmpModal(record: MasterHREmployeeRecord) {
    setEditingEmp(record);
    setEmpForm({
      rowOrder: record.rowOrder,
      srNo: record.srNo,
      name: record.name,
      department: record.department,
      position: record.position,
      badgeNo: record.badgeNo,
      location: record.location,
      doj: record.doj,
      nationality: record.nationality,
      saltNumber: record.saltNumber || '',
      agent: record.agent || deriveMasterHRAgentFromVisa(record.visa),
      visa: record.visa,
      visaNumber: record.visaNumber || '',
      contractor: record.contractor,
      contractorDesc: record.contractorDesc,
      mobileNumber: record.mobileNumber,
      countryNumber: record.countryNumber || '',
      ksaNumber: record.ksaNumber || '',
      email: record.email,
      companyEmail: record.companyEmail,
      temporaryPassword: record.temporaryPassword,
      manager: record.manager,
      costCenter: record.costCenter,
      managerEmail: record.managerEmail,
      iqamaNumber: record.iqamaNumber,
      iqamaProfession: record.iqamaProfession,
      iqamaExpiryDate: record.iqamaExpiryDate,
      address: record.address,
      shortAddress: record.shortAddress,
      remarks: record.remarks,
      probationRenewed: record.probationRenewed || '',
      probation15DaySentAt: record.probation15DaySentAt || '',
      probation15DaySentBy: record.probation15DaySentBy || '',
    });
    setEmpModalOpen(true);
  }

  function openEditTempModal(record: MasterHRTempIdRecord) {
    setEditingTemp(record);
    setTempForm({
      rowOrder: record.rowOrder,
      srNo: record.srNo,
      name: record.name,
      department: record.department,
      position: record.position,
      badgeNo: record.badgeNo,
      project: record.project,
      dojArrivalDate: record.dojArrivalDate,
      nationality: record.nationality,
      contractor: record.contractor,
      contactNumber: record.contactNumber,
      email: record.email,
      companyEmail: record.companyEmail,
      temporaryPassword: record.temporaryPassword,
      manager: record.manager,
      costCenter: record.costCenter,
      managerEmail: record.managerEmail,
    });
    setTempModalOpen(true);
  }

  async function handleSyncCurrentTabToCloud() {
    if (!profile) return;
    setSyncingBaseline(true);
    try {
      if (subTab === 'all_employees') {
        const count = await seedMasterHREmployeesBaseline(profile, MASTER_HR_EMPLOYEES_SEED);
        notify('success', `Saved ${count.toLocaleString()} All Employees records to Cloud Firestore.`);
      } else {
        const count = await seedMasterHRTempIdsBaseline(profile, MASTER_HR_TEMP_IDS_SEED);
        notify('success', `Saved ${count.toLocaleString()} Temporary ID records to Cloud Firestore.`);
      }
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSyncingBaseline(false);
    }
  }

  async function handleEmpSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (!empForm.name.trim()) {
      notify('error', 'Employee Name is required.');
      return;
    }
    setSaving(true);
    try {
      if (isEmpBaseline) {
        await seedMasterHREmployeesBaseline(profile, MASTER_HR_EMPLOYEES_SEED);
      }
      const normalizedEmpForm: MasterHREmployeeBaseFields = {
        ...empForm,
        saltNumber: resolvedEmpSalt,
        name: capitalizeUserTextOnCommit(empForm.name),
        department: capitalizeUserTextOnCommit(empForm.department),
        position: capitalizeUserTextOnCommit(empForm.position),
        location: capitalizeUserTextOnCommit(empForm.location),
        nationality: capitalizeUserTextOnCommit(empForm.nationality),
        agent: capitalizeUserTextOnCommit(empForm.agent),
        visa: capitalizeUserTextOnCommit(empForm.visa),
        contractor: capitalizeUserTextOnCommit(empForm.contractor),
        contractorDesc: capitalizeUserTextOnCommit(empForm.contractorDesc),
        manager: capitalizeUserTextOnCommit(empForm.manager),
        iqamaProfession: capitalizeUserTextOnCommit(empForm.iqamaProfession),
        address: capitalizeUserTextOnCommit(empForm.address),
        shortAddress: capitalizeUserTextOnCommit(empForm.shortAddress),
        remarks: capitalizeUserTextOnCommit(empForm.remarks),
      };
      if (editingEmp) {
        await updateMasterHREmployeeRecord(profile, editingEmp, normalizedEmpForm);
        notify('success', `Updated employee ${normalizedEmpForm.name}.`);
      } else {
        await createMasterHREmployeeRecord(profile, normalizedEmpForm);
        notify('success', `Added employee ${normalizedEmpForm.name}.`);
      }
      setEmpModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleTempSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (!tempForm.name.trim()) {
      notify('error', 'Name is required.');
      return;
    }
    setSaving(true);
    try {
      if (isTempBaseline) {
        await seedMasterHRTempIdsBaseline(profile, MASTER_HR_TEMP_IDS_SEED);
      }
      const normalizedTempForm: MasterHRTempIdBaseFields = {
        ...tempForm,
        name: capitalizeUserTextOnCommit(tempForm.name),
        department: capitalizeUserTextOnCommit(tempForm.department),
        position: capitalizeUserTextOnCommit(tempForm.position),
        project: capitalizeUserTextOnCommit(tempForm.project),
        nationality: capitalizeUserTextOnCommit(tempForm.nationality),
        contractor: capitalizeUserTextOnCommit(tempForm.contractor),
        manager: capitalizeUserTextOnCommit(tempForm.manager),
      };
      if (editingTemp) {
        await updateMasterHRTempIdRecord(profile, editingTemp, normalizedTempForm);
        notify('success', `Updated Temporary ID record for ${normalizedTempForm.name}.`);
      } else {
        await createMasterHRTempIdRecord(profile, normalizedTempForm);
        notify('success', `Added Temporary ID record for ${normalizedTempForm.name}.`);
      }
      setTempModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!profile || !deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'emp') {
        if (isEmpBaseline) {
          await seedMasterHREmployeesBaseline(profile, MASTER_HR_EMPLOYEES_SEED);
        }
        await deleteMasterHREmployeeRecord(profile, deleteTarget.record);
        notify('success', `Deleted ${deleteTarget.record.name || 'employee record'}.`);
      } else {
        if (isTempBaseline) {
          await seedMasterHRTempIdsBaseline(profile, MASTER_HR_TEMP_IDS_SEED);
        }
        await deleteMasterHRTempIdRecord(profile, deleteTarget.record);
        notify('success', `Deleted ${deleteTarget.record.name || 'temporary ID record'}.`);
      }
      setDeleteTarget(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  const activeIsBaseline = subTab === 'all_employees' ? isEmpBaseline : isTempBaseline;
  const activeFilterOptions = subTab === 'all_employees' ? empFilterOptions : tempFilterOptions;
  const hasFilters = Boolean(search || deptFilter || nationalityFilter || contractorFilter || extraFilter || agentFilter);

  return (
    <div className="space-y-5">
      {/* Header & Sub-Navigation Switch */}
      <div className="bg-white border border-[#E3E3E3] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-bold text-[#111111]">
              Master HR Record
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                activeIsBaseline
                  ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FED7AA]'
                  : 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
              }`}
            >
              {activeIsBaseline ? 'Baseline Preview' : 'Cloud Synced'}
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-1">
            Centralized HR directory across permanent employees and temporary badge / onboarding personnel.
          </p>
        </div>

        {/* Sub-Nav Toggle: All Employees vs Temporary ID */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Master HR Record views"
            className="inline-flex bg-[#F3F4F6] p-1 rounded-xl border border-[#E3E3E3]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'all_employees'}
              onClick={() => handleSwitchTab('all_employees')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                subTab === 'all_employees'
                  ? 'bg-[#1E1E22] text-white shadow-sm'
                  : 'text-[#475569] hover:text-[#111111]'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-[#FF6900]" />
              <span>All Employees</span>
              <span
                className={`font-mono text-[11px] px-1.5 py-0.5 rounded-md ${
                  subTab === 'all_employees'
                    ? 'bg-white/15 text-white'
                    : 'bg-white text-[#334155] border border-[#E2E8F0]'
                }`}
              >
                {activeEmployees.length.toLocaleString()}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'temporary_id'}
              onClick={() => handleSwitchTab('temporary_id')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                subTab === 'temporary_id'
                  ? 'bg-[#1E1E22] text-white shadow-sm'
                  : 'text-[#475569] hover:text-[#111111]'
              }`}
            >
              <IdCard className="w-3.5 h-3.5 text-[#FF6900]" />
              <span>Temporary ID</span>
              <span
                className={`font-mono text-[11px] px-1.5 py-0.5 rounded-md ${
                  subTab === 'temporary_id'
                    ? 'bg-white/15 text-white'
                    : 'bg-white text-[#334155] border border-[#E2E8F0]'
                }`}
              >
                {activeTempIds.length.toLocaleString()}
              </span>
            </button>
          </div>

          {activeIsBaseline && permissions.canCreateCandidate && (
            <button
              type="button"
              disabled={syncingBaseline}
              onClick={() => void handleSyncCurrentTabToCloud()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFEDD5] border border-[#FDBA74] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {syncingBaseline ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {syncingBaseline
                ? 'Saving to Cloud...'
                : `Save ${subTab === 'all_employees' ? 'Employees' : 'Temp IDs'} to Cloud`}
            </button>
          )}

          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={() =>
                subTab === 'all_employees'
                  ? exportMasterHREmployeesToExcel(filteredEmployees)
                  : exportMasterHRTempIdsToExcel(filteredTempIds)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0F766E]" />
              Export Excel
            </button>
          )}

          {subTab === 'all_employees' && (
            <button
              type="button"
              onClick={() => setProbationModalOpen(true)}
              className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                probationSummary.due.length > 0
                  ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FDBA74] hover:bg-[#FFEDD5]'
                  : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#F6F6F6]'
              }`}
              title="SRACO & MAWRD 15-day probation alerts and email drafts"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Probation Alerts</span>
              {probationSummary.due.length > 0 && (
                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {probationSummary.due.length}
                </span>
              )}
            </button>
          )}

          {permissions.canCreateCandidate && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {subTab === 'all_employees' ? 'Add Employee' : 'Add Temporary ID'}
            </button>
          )}
        </div>
      </div>

      {/* Live SRACO & MAWRD 15-Day Probation Alert Banner */}
      {subTab === 'all_employees' && probationSummary.due.length > 0 && (
        <div className="bg-[#FFF7ED] border border-[#FDBA74] rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#9A3412]">
                {probationSummary.due.length} SRACO / MAWRD Employee{probationSummary.due.length === 1 ? '' : 's'} Within 15 Days of Probation End
              </p>
              <p className="text-[11px] text-[#7C2D12] mt-0.5 truncate">
                {probationSummary.due
                  .slice(0, 3)
                  .map((i) => `${i.record.name} (${i.normalizedDept}, ${i.daysLeft}d left)`)
                  .join(' · ')}
                {probationSummary.due.length > 3 ? ` +${probationSummary.due.length - 3} more` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setProbationModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer shrink-0"
          >
            <Mail className="w-3.5 h-3.5" />
            Review &amp; Draft Emails
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              {subTab === 'all_employees' ? 'Total Employees' : 'Total Temporary IDs'}
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
              {kpis.total.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Showing {currentCount.toLocaleString()} matching filters
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#FFF4ED] text-[#C84D00] flex items-center justify-center">
            {subTab === 'all_employees' ? (
              <Users className="w-5 h-5" />
            ) : (
              <IdCard className="w-5 h-5" />
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Departments
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
              {kpis.depts}
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Active operational units
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#F1F5F9] text-[#334155] flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Nationalities
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
              {kpis.nats}
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Workforce diversity
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
            <Globe2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              {kpis.fourthLabel}
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
              {kpis.fourthValue.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              {kpis.contractorCount.toLocaleString()} contractor entries
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#065F46] flex items-center justify-center">
            <BadgeCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filters & Column Group Toolbar */}
      <div className="bg-white border border-[#E3E3E3] rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                subTab === 'all_employees'
                  ? 'Search name, badge no., SALT, agent, visa no., KSA/country no., Iqama, email...'
                  : 'Search name, badge no., project, email, position, manager, cost center...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by Department"
            className="px-3 py-2 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Departments ({activeFilterOptions.depts.length})</option>
            {activeFilterOptions.depts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={nationalityFilter}
            onChange={(e) => setNationalityFilter(e.target.value)}
            aria-label="Filter by Nationality"
            className="px-3 py-2 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Nationalities ({activeFilterOptions.nats.length})</option>
            {activeFilterOptions.nats.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>

          <select
            value={contractorFilter}
            onChange={(e) => setContractorFilter(e.target.value)}
            aria-label="Filter by Contractor"
            className="px-3 py-2 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Contractors ({activeFilterOptions.contractors.length})</option>
            {activeFilterOptions.contractors.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#F1F5F9]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={extraFilter}
              onChange={(e) => setExtraFilter(e.target.value)}
              aria-label={subTab === 'all_employees' ? 'Filter by Location' : 'Filter by Project'}
              className="px-3 py-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            >
              {subTab === 'all_employees' ? (
                <>
                  <option value="">All Locations ({empFilterOptions.locations.length})</option>
                  {empFilterOptions.locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </>
              ) : (
                <>
                  <option value="">All Projects ({tempFilterOptions.projects.length})</option>
                  {tempFilterOptions.projects.map((proj) => (
                    <option key={proj} value={proj}>
                      {proj}
                    </option>
                  ))}
                </>
              )}
            </select>

            {subTab === 'all_employees' && (
              <select
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                aria-label="Filter by Agent"
                className="px-3 py-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              >
                <option value="">All Agents ({empFilterOptions.agents.length})</option>
                {empFilterOptions.agents.map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex items-center gap-1 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-1">
              <Columns3 className="w-3.5 h-3.5 text-[#64748B] ml-1.5 mr-0.5" />
              {subTab === 'all_employees' ? (
                <>
                  {(
                    [
                      ['all', 'All Columns (29)'],
                      ['core', 'Core Profile'],
                      ['contact', 'Contact & Manager'],
                      ['iqama', 'Visa & Iqama'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setEmpColGroup(key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                        empColGroup === key
                          ? 'bg-[#1E1E22] text-white'
                          : 'text-[#475569] hover:text-[#111111]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </>
              ) : (
                <>
                  {(
                    [
                      ['all', 'All Columns (16)'],
                      ['core', 'Core Profile'],
                      ['contact', 'Contact & Manager'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTempColGroup(key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                        tempColGroup === key
                          ? 'bg-[#1E1E22] text-white'
                          : 'text-[#475569] hover:text-[#111111]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDeptFilter('');
                  setNationalityFilter('');
                  setContractorFilter('');
                  setExtraFilter('');
                  setAgentFilter('');
                }}
                className="px-2.5 py-1.5 text-xs font-semibold text-[#C84D00] hover:bg-[#FFF4ED] rounded-lg cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
            <label className="inline-flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Sort:</span>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
                className="px-2 py-1 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-[#111111]"
              >
                <option value="newest">Newly Added First</option>
                <option value="oldest">Original Order (Sr. 1 → End)</option>
              </select>
            </label>

            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-[#111111]"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
                <option value={0}>All ({currentCount.toLocaleString()})</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-2xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={`${subTab}-${empColGroup}-${tempColGroup}-${pageSize}-${safePage}-${currentCount}`}
          ariaLabel="Master HR table horizontal scrollbar"
        >
          {subTab === 'all_employees' ? (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#1E1E22] text-white text-[11px] uppercase tracking-wider">
                  {visibleEmpColumns.map((col) => {
                    const stickyLeftClass =
                      col.key === 'srNo'
                        ? 'sticky left-0 z-30 bg-[#1E1E22] w-[58px] min-w-[58px]'
                        : col.key === 'name'
                          ? 'sticky left-[58px] z-30 bg-[#1E1E22] min-w-[190px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)]'
                          : '';
                    return (
                      <th
                        key={col.key}
                        className={`px-3 py-3 font-semibold whitespace-nowrap border-r border-white/10 last:border-r-0 ${stickyLeftClass}`}
                      >
                        {col.label}
                      </th>
                    );
                  })}
                  <th className="px-3 py-3 font-semibold whitespace-nowrap text-right sticky right-0 z-30 bg-[#1E1E22] shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.35)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEF] text-xs">
                {pagedEmployees.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleEmpColumns.length + 1}
                      className="px-4 py-12 text-center text-[#64748B]"
                    >
                      No employee records match your active filters.
                    </td>
                  </tr>
                ) : (
                  pagedEmployees.map((row) => {
                    const revealed = Boolean(revealedPasswords[row.id]);
                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-[#FFF9F5] transition-colors group"
                      >
                        {visibleEmpColumns.map((col) => {
                          const rawVal = String(row[col.key] ?? '');
                          const stickyLeftCellClass =
                            col.key === 'srNo'
                              ? 'sticky left-0 z-10 bg-white group-hover:bg-[#FFF9F5] w-[58px] min-w-[58px] border-r border-[#F1F5F9]'
                              : col.key === 'name'
                                ? 'sticky left-[58px] z-10 bg-white group-hover:bg-[#FFF9F5] min-w-[190px] border-r border-[#E2E8F0] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]'
                                : '';
                          if (col.secret) {
                            return (
                              <td
                                key={col.key}
                                className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-[#334155]"
                              >
                                {rawVal ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span>{revealed ? rawVal : '••••••••'}</span>
                                    <button
                                      type="button"
                                      onClick={() => toggleRevealPassword(row.id)}
                                      aria-label={revealed ? 'Hide password' : 'Reveal password'}
                                      className="p-0.5 text-[#64748B] hover:text-[#111111] cursor-pointer"
                                    >
                                      {revealed ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </span>
                                ) : (
                                  <span className="text-[#CBD5E1]">—</span>
                                )}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={col.key}
                              className={`px-3 py-2.5 whitespace-nowrap ${
                                col.mono
                                  ? 'font-mono text-[11px] text-[#334155]'
                                  : col.key === 'name'
                                    ? 'font-semibold text-[#111111]'
                                    : 'text-[#334155]'
                              } ${stickyLeftCellClass}`}
                            >
                              {rawVal || <span className="text-[#CBD5E1]">—</span>}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2.5 whitespace-nowrap text-right sticky right-0 z-10 bg-white group-hover:bg-[#FFF9F5] border-l border-[#E2E8F0] shadow-[-2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                          <div className="inline-flex items-center gap-1">
                            {permissions.canEditCandidate && (
                              <button
                                type="button"
                                onClick={() => openEditEmpModal(row)}
                                title="Edit Employee"
                                className="p-1.5 text-[#475569] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ kind: 'emp', record: row })}
                                title="Delete Employee"
                                className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#1E1E22] text-white text-[11px] uppercase tracking-wider">
                  {visibleTempColumns.map((col) => {
                    const stickyLeftClass =
                      col.key === 'srNo'
                        ? 'sticky left-0 z-30 bg-[#1E1E22] w-[58px] min-w-[58px]'
                        : col.key === 'name'
                          ? 'sticky left-[58px] z-30 bg-[#1E1E22] min-w-[190px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)]'
                          : '';
                    return (
                      <th
                        key={col.key}
                        className={`px-3 py-3 font-semibold whitespace-nowrap border-r border-white/10 last:border-r-0 ${stickyLeftClass}`}
                      >
                        {col.label}
                      </th>
                    );
                  })}
                  <th className="px-3 py-3 font-semibold whitespace-nowrap text-right sticky right-0 z-30 bg-[#1E1E22] shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.35)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEF] text-xs">
                {pagedTempIds.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleTempColumns.length + 1}
                      className="px-4 py-12 text-center text-[#64748B]"
                    >
                      No Temporary ID records match your active filters.
                    </td>
                  </tr>
                ) : (
                  pagedTempIds.map((row) => {
                    const revealed = Boolean(revealedPasswords[row.id]);
                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-[#FFF9F5] transition-colors group"
                      >
                        {visibleTempColumns.map((col) => {
                          const rawVal = String(row[col.key] ?? '');
                          const stickyLeftCellClass =
                            col.key === 'srNo'
                              ? 'sticky left-0 z-10 bg-white group-hover:bg-[#FFF9F5] w-[58px] min-w-[58px] border-r border-[#F1F5F9]'
                              : col.key === 'name'
                                ? 'sticky left-[58px] z-10 bg-white group-hover:bg-[#FFF9F5] min-w-[190px] border-r border-[#E2E8F0] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]'
                                : '';
                          if (col.secret) {
                            return (
                              <td
                                key={col.key}
                                className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-[#334155]"
                              >
                                {rawVal ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span>{revealed ? rawVal : '••••••••'}</span>
                                    <button
                                      type="button"
                                      onClick={() => toggleRevealPassword(row.id)}
                                      aria-label={revealed ? 'Hide password' : 'Reveal password'}
                                      className="p-0.5 text-[#64748B] hover:text-[#111111] cursor-pointer"
                                    >
                                      {revealed ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </span>
                                ) : (
                                  <span className="text-[#CBD5E1]">—</span>
                                )}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={col.key}
                              className={`px-3 py-2.5 whitespace-nowrap ${
                                col.mono
                                  ? 'font-mono text-[11px] text-[#334155]'
                                  : col.key === 'name'
                                    ? 'font-semibold text-[#111111]'
                                    : 'text-[#334155]'
                              } ${stickyLeftCellClass}`}
                            >
                              {rawVal || <span className="text-[#CBD5E1]">—</span>}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2.5 whitespace-nowrap text-right sticky right-0 z-10 bg-white group-hover:bg-[#FFF9F5] border-l border-[#E2E8F0] shadow-[-2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                          <div className="inline-flex items-center gap-1">
                            {permissions.canEditCandidate && (
                              <button
                                type="button"
                                onClick={() => openEditTempModal(row)}
                                title="Edit Temporary ID"
                                className="p-1.5 text-[#475569] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ kind: 'temp', record: row })}
                                title="Delete Temporary ID"
                                className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </ScrollableTableWrapper>

        {/* Pagination Footer */}
        <div className="px-4 py-3 bg-[#F8FAFC] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
          <div>
            Showing{' '}
            <strong className="text-[#111111]">
              {currentCount === 0 ? 0 : pageSize === 0 ? 1 : (safePage - 1) * pageSize + 1}
            </strong>
            {' – '}
            <strong className="text-[#111111]">
              {pageSize === 0 ? currentCount : Math.min(safePage * pageSize, currentCount)}
            </strong>{' '}
            of <strong className="text-[#111111]">{currentCount.toLocaleString()}</strong> records
          </div>

          {pageSize > 0 && totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2 font-mono text-[11px] text-[#334155]">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit All Employees Modal */}
      {empModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E1E22]/60 backdrop-blur-[1px]">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold">
                  {editingEmp ? `Edit Employee — ${editingEmp.name || editingEmp.badgeNo}` : 'Add New Employee'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEmpModalOpen(false)}
                className="p-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEmpSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C84D00] mb-3">
                  Employee Profile & Assignment
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldInput label="Sr." value={empForm.srNo} onChange={(v) => setEmpForm({ ...empForm, srNo: v })} />
                  <FieldInput label="Name *" required capitalize value={empForm.name} onChange={(v) => setEmpForm({ ...empForm, name: v })} />
                  <FieldInput label="Badge No." value={empForm.badgeNo} onChange={(v) => setEmpForm({ ...empForm, badgeNo: v })} />
                  <FieldInput label="Department" options={modalOptions.department} allowCustom={false} value={empForm.department} onChange={(v) => setEmpForm({ ...empForm, department: v })} />
                  <FieldInput label="Position" options={modalOptions.position} value={empForm.position} onChange={(v) => setEmpForm({ ...empForm, position: v })} />
                  <FieldInput label="Location" options={modalOptions.location} value={empForm.location} onChange={(v) => setEmpForm({ ...empForm, location: v })} />
                  <FieldInput label="DOJ" value={empForm.doj} onChange={(v) => setEmpForm({ ...empForm, doj: v })} />
                  <FieldInput label="Nationality" options={modalOptions.nationality} value={empForm.nationality} onChange={(v) => setEmpForm({ ...empForm, nationality: v })} />
                  <FieldInput
                    label="SALT Number"
                    value={resolvedEmpSalt}
                    disabled
                    placeholder="Assigned in Recruitment Plan"
                    helperText={
                      resolvedEmpSalt
                        ? 'Matched from Recruitment Plan by employee name.'
                        : 'Assigned only in Recruitment Plan (auto-fills when name matches).'
                    }
                    onChange={() => {}}
                  />
                  <FieldInput label="Agent" options={modalOptions.agent} value={empForm.agent} onChange={(v) => setEmpForm({ ...empForm, agent: v })} />
                  <FieldInput
                    label="Visa"
                    options={modalOptions.visa}
                    value={empForm.visa}
                    onChange={(v) =>
                      setEmpForm((prev) => ({
                        ...prev,
                        visa: v,
                        agent: deriveMasterHRAgentFromVisa(v, prev.agent),
                      }))
                    }
                  />
                  <FieldInput label="Visa Number" value={empForm.visaNumber} onChange={(v) => setEmpForm({ ...empForm, visaNumber: v })} />
                  <FieldInput label="Contractor" options={modalOptions.contractor} value={empForm.contractor} onChange={(v) => setEmpForm({ ...empForm, contractor: v })} />
                  <FieldInput label="Contractor Desc" options={modalOptions.contractorDesc} value={empForm.contractorDesc} onChange={(v) => setEmpForm({ ...empForm, contractorDesc: v })} className="sm:col-span-2" />
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C84D00] mb-3">
                  Contact, Account & Reporting Manager
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldInput label="Mobile Number" value={empForm.mobileNumber} onChange={(v) => setEmpForm({ ...empForm, mobileNumber: v })} />
                  <FieldInput label="Candidate Country Number" value={empForm.countryNumber} onChange={(v) => setEmpForm({ ...empForm, countryNumber: v })} />
                  <FieldInput label="KSA Number" value={empForm.ksaNumber} onChange={(v) => setEmpForm({ ...empForm, ksaNumber: v })} />
                  <FieldInput label="Email" value={empForm.email} onChange={(v) => setEmpForm({ ...empForm, email: v })} />
                  <FieldInput label="Company Email" value={empForm.companyEmail} onChange={(v) => setEmpForm({ ...empForm, companyEmail: v })} />
                  <FieldInput label="Temporary Password" value={empForm.temporaryPassword} onChange={(v) => setEmpForm({ ...empForm, temporaryPassword: v })} />
                  <FieldInput label="Manager" options={modalOptions.manager} value={empForm.manager} onChange={(v) => setEmpForm({ ...empForm, manager: v })} />
                  <FieldInput label="Cost Center" value={empForm.costCenter} onChange={(v) => setEmpForm({ ...empForm, costCenter: v })} />
                  <FieldInput label="Manager Email" value={empForm.managerEmail} onChange={(v) => setEmpForm({ ...empForm, managerEmail: v })} className="sm:col-span-2" />
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C84D00] mb-3">
                  Iqama, Address & Remarks
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldInput label="Iqama Number" value={empForm.iqamaNumber} onChange={(v) => setEmpForm({ ...empForm, iqamaNumber: v })} />
                  <FieldInput label="Iqama Profession" options={modalOptions.iqamaProfession} value={empForm.iqamaProfession} onChange={(v) => setEmpForm({ ...empForm, iqamaProfession: v })} />
                  <FieldInput label="Iqama Expiry date" value={empForm.iqamaExpiryDate} onChange={(v) => setEmpForm({ ...empForm, iqamaExpiryDate: v })} />
                  <FieldInput label="Address" capitalize value={empForm.address} onChange={(v) => setEmpForm({ ...empForm, address: v })} className="sm:col-span-2" />
                  <FieldInput label="Short Address" capitalize value={empForm.shortAddress} onChange={(v) => setEmpForm({ ...empForm, shortAddress: v })} />
                  <FieldInput label="Remarks" capitalize value={empForm.remarks} onChange={(v) => setEmpForm({ ...empForm, remarks: v })} className="sm:col-span-3" />
                  <FieldInput
                    label="Probation Renewed / Confirmed"
                    placeholder="e.g. Renewed / Confirmed (leave blank if pending)"
                    value={empForm.probationRenewed || ''}
                    onChange={(v) => setEmpForm({ ...empForm, probationRenewed: v })}
                    helperText="SRACO / MAWRD employees with a value here are skipped from 15-day probation alerts."
                    className="sm:col-span-2"
                  />
                  <FieldInput
                    label="15-Day Probation Alert Sent"
                    disabled
                    value={
                      empForm.probation15DaySentAt
                        ? formatSentTimestamp(empForm.probation15DaySentAt)
                        : ''
                    }
                    placeholder="Not sent yet"
                    helperText={
                      empForm.probation15DaySentBy
                        ? `Stamped by ${empForm.probation15DaySentBy}`
                        : 'Automatically stamped once sent.'
                    }
                    onChange={() => {}}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#E3E3E3] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEmpModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingEmp ? 'Save Changes' : 'Add Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Temporary ID Modal */}
      {tempModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E1E22]/60 backdrop-blur-[1px]">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <IdCard className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold">
                  {editingTemp
                    ? `Edit Temporary ID — ${editingTemp.name || editingTemp.badgeNo}`
                    : 'Add New Temporary ID'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTempModalOpen(false)}
                className="p-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTempSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C84D00] mb-3">
                  Temporary ID & Project Assignment
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldInput label="Sr." value={tempForm.srNo} onChange={(v) => setTempForm({ ...tempForm, srNo: v })} />
                  <FieldInput label="Name *" required capitalize value={tempForm.name} onChange={(v) => setTempForm({ ...tempForm, name: v })} />
                  <FieldInput label="Badge No." value={tempForm.badgeNo} onChange={(v) => setTempForm({ ...tempForm, badgeNo: v })} />
                  <FieldInput label="Department" options={modalOptions.department} allowCustom={false} value={tempForm.department} onChange={(v) => setTempForm({ ...tempForm, department: v })} />
                  <FieldInput label="Position" options={modalOptions.position} value={tempForm.position} onChange={(v) => setTempForm({ ...tempForm, position: v })} />
                  <FieldInput label="Project" options={modalOptions.project} value={tempForm.project} onChange={(v) => setTempForm({ ...tempForm, project: v })} />
                  <FieldInput label="DOJ/ARRIVAL DATE" value={tempForm.dojArrivalDate} onChange={(v) => setTempForm({ ...tempForm, dojArrivalDate: v })} />
                  <FieldInput label="Nationality" options={modalOptions.nationality} value={tempForm.nationality} onChange={(v) => setTempForm({ ...tempForm, nationality: v })} />
                  <FieldInput label="Contractor" options={modalOptions.contractor} value={tempForm.contractor} onChange={(v) => setTempForm({ ...tempForm, contractor: v })} />
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C84D00] mb-3">
                  Contact, Account & Manager
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldInput label="Contact Number" value={tempForm.contactNumber} onChange={(v) => setTempForm({ ...tempForm, contactNumber: v })} />
                  <FieldInput label="Email" value={tempForm.email} onChange={(v) => setTempForm({ ...tempForm, email: v })} />
                  <FieldInput label="Company Email" value={tempForm.companyEmail} onChange={(v) => setTempForm({ ...tempForm, companyEmail: v })} />
                  <FieldInput label="Temporary Password" value={tempForm.temporaryPassword} onChange={(v) => setTempForm({ ...tempForm, temporaryPassword: v })} />
                  <FieldInput label="Manager" options={modalOptions.manager} value={tempForm.manager} onChange={(v) => setTempForm({ ...tempForm, manager: v })} />
                  <FieldInput label="Cost Center" value={tempForm.costCenter} onChange={(v) => setTempForm({ ...tempForm, costCenter: v })} />
                  <FieldInput label="Manager Email" value={tempForm.managerEmail} onChange={(v) => setTempForm({ ...tempForm, managerEmail: v })} className="sm:col-span-2" />
                </div>
              </div>

              <div className="pt-4 border-t border-[#E3E3E3] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setTempModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingTemp ? 'Save Changes' : 'Add Temporary ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E1E22]/60">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl p-6 max-w-md w-full shadow-xl">
            <h3 className="font-display text-base font-bold text-[#111111]">
              Delete {deleteTarget.kind === 'emp' ? 'Employee Record' : 'Temporary ID Record'}
            </h3>
            <p className="mt-2 text-xs text-[#64748B] leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-[#111111]">
                {deleteTarget.record.name || deleteTarget.record.badgeNo || `Sr. ${deleteTarget.record.srNo}`}
              </strong>
              ? This action cannot be undone.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {probationModalOpen && (
        <ProbationRemindersModal
          summary={probationSummary}
          isBaseline={isEmpBaseline}
          onClose={() => setProbationModalOpen(false)}
        />
      )}
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  required,
  disabled = false,
  placeholder,
  helperText,
  options,
  allowCustom = true,
  capitalize = false,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  helperText?: string;
  options?: string[];
  allowCustom?: boolean;
  capitalize?: boolean;
  className?: string;
}) {
  const cleanLabel = label.replace(/\s*\*\s*$/, '');
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] font-semibold text-[#475569] mb-1">
        {label}
      </span>
      {options && options.length >= 2 ? (
        <SmartDroplistControl
          value={value}
          options={options}
          onChange={onChange}
          placeholder={`Select ${cleanLabel}...`}
          customPlaceholder={`Enter new ${cleanLabel}...`}
          required={required}
          disabled={disabled}
          allowSingleDropdown={false}
          allowCustom={allowCustom}
          inputClassName="px-3 py-1.5 text-xs bg-[#F8FAFC] border-[#E2E8F0] focus:bg-white"
        />
      ) : (
        <input
          type="text"
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            if (disabled) return;
            onChange(e.target.value);
          }}
          onBlur={(e) => {
            if (!capitalize) return;
            const formatted = capitalizeUserTextOnCommit(e.target.value);
            if (formatted !== e.target.value) onChange(formatted);
          }}
          className={`w-full px-3 py-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] disabled:bg-[#F1F5F9] disabled:text-[#475569] disabled:cursor-not-allowed ${
            capitalize ? 'capitalize' : ''
          }`}
        />
      )}
      {helperText && (
        <span className="block mt-1 text-[10px] text-[#64748B]">
          {helperText}
        </span>
      )}
    </label>
  );
}
