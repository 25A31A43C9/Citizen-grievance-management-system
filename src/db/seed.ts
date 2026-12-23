// src/db/seed.ts
import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiPredictions,
  auditLogs,
  citizenProfiles,
  complaintCategories,
  complaints,
  complaintStatusHistory,
  departmentMappings,
  departments,
  duplicateGroupMembers,
  duplicateGroups,
  escalationRecords,
  escalationRules,
  notifications,
  officers,
  resolutionRecords,
  routingFeedback,
  users,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function ensureDepartmentsAndCategoriesSynced(): Promise<void> {
  const requiredDepts = [
    {
      code: 'R_AND_B',
      name: 'Roads and Buildings Department',
      description: 'Major district roads, state highways, arterial urban corridors, culverts, and public buildings.',
      jurisdictionScope: 'highway_major',
      contactEmail: 'roads.major@civic.gov.in',
      defaultSlaHours: 72,
    },
    {
      code: 'PANCHAYAT',
      name: 'Panchayat Raj Department',
      description: 'Rural village internal roads, gram panchayat lanes, rural drainage, and village civic assets.',
      jurisdictionScope: 'rural_village',
      contactEmail: 'panchayat.raj@civic.gov.in',
      defaultSlaHours: 72,
    },
    {
      code: 'MUNICIPAL',
      name: 'Municipal Administration Department',
      description: 'Garbage collection, solid waste management, public sanitation, encroachments, and civic amenities.',
      jurisdictionScope: 'urban_municipal',
      contactEmail: 'municipal@civic.gov.in',
      defaultSlaHours: 48,
    },
    {
      code: 'DRAIN',
      name: 'Drainage and Sewerage Department',
      description: 'Blocked stormwater drains, overflowing manholes, underground sewer leaks, and waterlogging.',
      jurisdictionScope: 'urban_municipal',
      contactEmail: 'drainage@civic.gov.in',
      defaultSlaHours: 36,
    },
    {
      code: 'WATER',
      name: 'Water Supply Department',
      description: 'Drinking water pipelines, overhead tanks, borewells, contamination, and pressure issues.',
      jurisdictionScope: 'all',
      contactEmail: 'water.grievance@civic.gov.in',
      defaultSlaHours: 24,
    },
    {
      code: 'ELEC',
      name: 'Electricity Department',
      description: 'Power outages, fallen wires, transformer faults, streetlights, and voltage fluctuations.',
      jurisdictionScope: 'all',
      contactEmail: 'power.grievance@civic.gov.in',
      defaultSlaHours: 12,
    },
    {
      code: 'HEALTH',
      name: 'Health Department',
      description: 'Primary health centres, mosquito fogging, vector control, food safety, and epidemic alerts.',
      jurisdictionScope: 'all',
      contactEmail: 'health@civic.gov.in',
      defaultSlaHours: 24,
    },
    {
      code: 'EDU',
      name: 'Education Department',
      description: 'Government school infrastructure, teacher attendance, midday meals, and drinking water at schools.',
      jurisdictionScope: 'all',
      contactEmail: 'education@civic.gov.in',
      defaultSlaHours: 96,
    },
    {
      code: 'POLICE',
      name: 'Police Department',
      description: 'Public safety, law and order, traffic enforcement, emergency hazards, and citizen protection.',
      jurisdictionScope: 'all',
      contactEmail: 'police.grievance@civic.gov.in',
      defaultSlaHours: 12,
    },
    {
      code: 'REVENUE',
      name: 'Revenue and Land Records Department',
      description: 'Land mutation, survey boundaries, patta records, encroachments, and civic certificates.',
      jurisdictionScope: 'all',
      contactEmail: 'revenue@civic.gov.in',
      defaultSlaHours: 120,
    },
    {
      code: 'AGRI',
      name: 'Agriculture Department',
      description: 'Irrigation canals, crop insurance, seed/fertilizer distribution, and rural farming support.',
      jurisdictionScope: 'rural_village',
      contactEmail: 'agriculture@civic.gov.in',
      defaultSlaHours: 72,
    },
    {
      code: 'TRANS',
      name: 'Transport Department',
      description: 'Public bus connectivity, bus shelter damage, road signage, traffic signals, and transit safety.',
      jurisdictionScope: 'all',
      contactEmail: 'transport@civic.gov.in',
      defaultSlaHours: 48,
    },
    {
      code: 'WOMEN_CHILD',
      name: 'Women and Child Welfare Department',
      description: 'Anganwadi centres, nutrition schemes, maternal support, and women/child safety services.',
      jurisdictionScope: 'all',
      contactEmail: 'wcd.grievance@civic.gov.in',
      defaultSlaHours: 24,
    },
    {
      code: 'GENERAL',
      name: 'Other',
      description: 'Unclassified or cross-departmental grievances requiring manual administrative triage.',
      jurisdictionScope: 'all',
      contactEmail: 'helpdesk@civic.gov.in',
      defaultSlaHours: 72,
    },
  ];

  for (const d of requiredDepts) {
    await db
      .insert(departments)
      .values(d)
      .onConflictDoUpdate({
        target: departments.code,
        set: { name: d.name, description: d.description },
      });
  }

  const allDepts = await db.select().from(departments);
  const deptByCode = Object.fromEntries(allDepts.map((d) => [d.code, d]));

  const extraCategories = [
    { slug: 'law-order-safety', name: 'Police and Public Safety', description: 'Law and order, safety complaints, and traffic enforcement', defaultDepartmentId: deptByCode['POLICE'].id, defaultSlaHours: 12 },
    { slug: 'revenue-land', name: 'Revenue and Land Records', description: 'Land records, mutation, certificates, and survey issues', defaultDepartmentId: deptByCode['REVENUE'].id, defaultSlaHours: 120 },
    { slug: 'agriculture', name: 'Agriculture', description: 'Irrigation, crops, fertilizers, and farm support issues', defaultDepartmentId: deptByCode['AGRI'].id, defaultSlaHours: 72 },
    { slug: 'women-child-welfare', name: 'Women and Child Welfare', description: 'Anganwadi, nutrition, and safety welfare grievances', defaultDepartmentId: deptByCode['WOMEN_CHILD'].id, defaultSlaHours: 24 },
  ];

  for (const c of extraCategories) {
    await db.insert(complaintCategories).values(c).onConflictDoNothing();
  }
}

async function runSeed(): Promise<void> {
  const existingDepts = await db.select({ id: departments.id }).from(departments).limit(1);
  if (existingDepts.length > 0) {
    await ensureDepartmentsAndCategoriesSynced();
    return;
  }

  console.log('Seeding initial CivicResolve government departments, mappings, and demo records...');

  // 1. Departments
  const deptDefs = [
    {
      code: 'WATER',
      name: 'Water Supply Department',
      description: 'Drinking water pipelines, overhead tanks, borewells, contamination, and pressure issues.',
      jurisdictionScope: 'all',
      contactEmail: 'water.grievance@civic.gov.in',
      defaultSlaHours: 24,
    },
    {
      code: 'ELEC',
      name: 'Electricity Department',
      description: 'Power outages, fallen wires, transformer faults, streetlights, and voltage fluctuations.',
      jurisdictionScope: 'all',
      contactEmail: 'power.grievance@civic.gov.in',
      defaultSlaHours: 12,
    },
    {
      code: 'R_AND_B',
      name: 'Roads and Buildings Department',
      description: 'Major district roads, state highways, arterial urban corridors, culverts, and public buildings.',
      jurisdictionScope: 'highway_major',
      contactEmail: 'roads.major@civic.gov.in',
      defaultSlaHours: 72,
    },
    {
      code: 'PANCHAYAT',
      name: 'Panchayat Raj Department',
      description: 'Rural village internal roads, gram panchayat lanes, rural drainage, and village civic assets.',
      jurisdictionScope: 'rural_village',
      contactEmail: 'panchayat.raj@civic.gov.in',
      defaultSlaHours: 72,
    },
    {
      code: 'DRAIN',
      name: 'Drainage and Sewerage Department',
      description: 'Blocked stormwater drains, overflowing manholes, underground sewer leaks, and waterlogging.',
      jurisdictionScope: 'urban_municipal',
      contactEmail: 'drainage@civic.gov.in',
      defaultSlaHours: 36,
    },
    {
      code: 'MUNICIPAL',
      name: 'Municipal Administration',
      description: 'Garbage collection, solid waste management, public sanitation, encroachments, and civic amenities.',
      jurisdictionScope: 'urban_municipal',
      contactEmail: 'municipal@civic.gov.in',
      defaultSlaHours: 48,
    },
    {
      code: 'HEALTH',
      name: 'Public Health Department',
      description: 'Primary health centres, mosquito fogging, vector control, food safety, and epidemic alerts.',
      jurisdictionScope: 'all',
      contactEmail: 'health@civic.gov.in',
      defaultSlaHours: 24,
    },
    {
      code: 'EDU',
      name: 'Education Department',
      description: 'Government school infrastructure, teacher attendance, midday meals, and drinking water at schools.',
      jurisdictionScope: 'all',
      contactEmail: 'education@civic.gov.in',
      defaultSlaHours: 96,
    },
    {
      code: 'TRANS',
      name: 'Transport Department',
      description: 'Public bus connectivity, bus shelter damage, road signage, traffic signals, and transit safety.',
      jurisdictionScope: 'all',
      contactEmail: 'transport@civic.gov.in',
      defaultSlaHours: 48,
    },
    {
      code: 'GENERAL',
      name: 'General Civic Services',
      description: 'Unclassified or cross-departmental grievances requiring manual administrative triage.',
      jurisdictionScope: 'all',
      contactEmail: 'helpdesk@civic.gov.in',
      defaultSlaHours: 72,
    },
  ];

  const insertedDepts = await db.insert(departments).values(deptDefs).returning();
  const deptByCode = Object.fromEntries(insertedDepts.map((d) => [d.code, d]));

  // 2. Complaint Categories
  const catDefs = [
    { slug: 'water-supply', name: 'Water Supply', description: 'Drinking water shortage, leakage, or contamination', defaultDepartmentId: deptByCode['WATER'].id, defaultSlaHours: 24 },
    { slug: 'electricity', name: 'Electricity', description: 'Power outage, transformer issue, or faulty streetlights', defaultDepartmentId: deptByCode['ELEC'].id, defaultSlaHours: 12 },
    { slug: 'roads-infrastructure', name: 'Roads and Infrastructure', description: 'Potholes, damaged village roads, highways, and bridges', defaultDepartmentId: deptByCode['R_AND_B'].id, defaultSlaHours: 72 },
    { slug: 'drainage-sewage', name: 'Drainage and Sewage', description: 'Blocked drains, overflowing sewage, and waterlogging', defaultDepartmentId: deptByCode['DRAIN'].id, defaultSlaHours: 36 },
    { slug: 'garbage-sanitation', name: 'Garbage and Sanitation', description: 'Uncollected waste, illegal dumping, and public toilets', defaultDepartmentId: deptByCode['MUNICIPAL'].id, defaultSlaHours: 48 },
    { slug: 'public-health', name: 'Public Health', description: 'Health center issues, stagnant water fogging, sanitation risks', defaultDepartmentId: deptByCode['HEALTH'].id, defaultSlaHours: 24 },
    { slug: 'education', name: 'Education', description: 'School classrooms, facilities, and midday meal services', defaultDepartmentId: deptByCode['EDU'].id, defaultSlaHours: 96 },
    { slug: 'transport', name: 'Transport', description: 'Public buses, shelters, traffic signals, and signage', defaultDepartmentId: deptByCode['TRANS'].id, defaultSlaHours: 48 },
    { slug: 'municipal-services', name: 'Municipal Services', description: 'Parks, community halls, property certificates, and local services', defaultDepartmentId: deptByCode['MUNICIPAL'].id, defaultSlaHours: 72 },
    { slug: 'other-services', name: 'Other Government Services', description: 'Cross-cutting civic requests for manual triage', defaultDepartmentId: deptByCode['GENERAL'].id, defaultSlaHours: 72 },
  ];

  const insertedCats = await db.insert(complaintCategories).values(catDefs).returning();
  const catBySlug = Object.fromEntries(insertedCats.map((c) => [c.slug, c]));

  // 3. Jurisdiction Department Mappings
  await db.insert(departmentMappings).values([
    {
      categoryId: catBySlug['water-supply'].id,
      departmentId: deptByCode['WATER'].id,
      jurisdictionType: 'all',
      keywordPattern: 'drinking water,pipeline,borewell,tap,leakage,water supply',
      priorityWeight: 10,
      notes: 'All drinking water complaints route to Water Supply Department.',
    },
    {
      categoryId: catBySlug['roads-infrastructure'].id,
      departmentId: deptByCode['PANCHAYAT'].id,
      jurisdictionType: 'rural_village',
      keywordPattern: 'village road,gram panchayat,panchayat,mandal road,rural road',
      priorityWeight: 20,
      notes: 'Internal village roads fall under Panchayat Raj Department.',
    },
    {
      categoryId: catBySlug['roads-infrastructure'].id,
      departmentId: deptByCode['R_AND_B'].id,
      jurisdictionType: 'highway_major',
      keywordPattern: 'highway,main road,state highway,flyover,major road,district road',
      priorityWeight: 20,
      notes: 'State highways and major arterial roads fall under Roads & Buildings.',
    },
    {
      categoryId: catBySlug['roads-infrastructure'].id,
      departmentId: deptByCode['MUNICIPAL'].id,
      jurisdictionType: 'urban_municipal',
      keywordPattern: 'ward lane,colony road,footpath,municipal street',
      priorityWeight: 15,
      notes: 'Internal urban ward streets are managed by Municipal Administration.',
    },
    {
      categoryId: catBySlug['electricity'].id,
      departmentId: deptByCode['ELEC'].id,
      jurisdictionType: 'all',
      keywordPattern: 'power,electricity,transformer,pole,wire,streetlight,outage',
      priorityWeight: 10,
      notes: 'Electrical outages and safety hazards route to Electricity Department.',
    },
    {
      categoryId: catBySlug['drainage-sewage'].id,
      departmentId: deptByCode['DRAIN'].id,
      jurisdictionType: 'urban_municipal',
      keywordPattern: 'drain,sewer,manhole,waterlogging,overflow,stormwater',
      priorityWeight: 15,
      notes: 'Urban drainage and sewerage blockages route to Drainage Department.',
    },
    {
      categoryId: catBySlug['garbage-sanitation'].id,
      departmentId: deptByCode['MUNICIPAL'].id,
      jurisdictionType: 'urban_municipal',
      keywordPattern: 'garbage,waste,trash,sanitation,dumping,dustbin',
      priorityWeight: 12,
      notes: 'Solid waste collection routes to Municipal Administration.',
    },
  ]);

  // 4. Configurable Escalation Rules
  await db.insert(escalationRules).values([
    { priority: 'critical', slaHours: 12, escalateAfterHours: 12, notifySenior: true, isActive: true },
    { priority: 'high', slaHours: 24, escalateAfterHours: 24, notifySenior: true, isActive: true },
    { priority: 'medium', slaHours: 72, escalateAfterHours: 72, notifySenior: true, isActive: true },
    { priority: 'low', slaHours: 120, escalateAfterHours: 120, notifySenior: false, isActive: true },
  ]);

  // 5. Demo Citizens & Officers (clearly marked isDemo: true)
  const demoUsers = await db
    .insert(users)
    .values([
      { uid: 'demo-citizen-1', email: 'ramesh.k@demo.civic', fullName: 'Ramesh Kumar', role: 'citizen', preferredLanguage: 'en', isDemo: true },
      { uid: 'demo-citizen-2', email: 'lakshmi.d@demo.civic', fullName: 'Lakshmi Devi', role: 'citizen', preferredLanguage: 'te', isDemo: true },
      { uid: 'demo-citizen-3', email: 'anita.s@demo.civic', fullName: 'Anita Sharma', role: 'citizen', preferredLanguage: 'hi', isDemo: true },
      { uid: 'demo-officer-rb', email: 'vikram.rb@demo.civic', fullName: 'Vikram Rao', role: 'officer', preferredLanguage: 'en', isDemo: true },
      { uid: 'demo-officer-pr', email: 'kavitha.pr@demo.civic', fullName: 'Kavitha Reddy', role: 'officer', preferredLanguage: 'te', isDemo: true },
      { uid: 'demo-officer-ws', email: 'suresh.ws@demo.civic', fullName: 'Suresh Nair', role: 'officer', preferredLanguage: 'en', isDemo: true },
      { uid: 'demo-officer-el', email: 'meera.el@demo.civic', fullName: 'Meera Iyer', role: 'officer', preferredLanguage: 'en', isDemo: true },
      { uid: 'demo-officer-mu', email: 'arjun.mu@demo.civic', fullName: 'Arjun Patel', role: 'officer', preferredLanguage: 'en', isDemo: true },
    ])
    .returning();

  const userByUid = Object.fromEntries(demoUsers.map((u) => [u.uid, u]));

  await db.insert(citizenProfiles).values([
    { userId: userByUid['demo-citizen-1'].id, preferredLanguage: 'en', defaultWard: 'Ward 14', defaultLocality: 'Madhapur', localityType: 'urban_municipal' },
    { userId: userByUid['demo-citizen-2'].id, preferredLanguage: 'te', defaultWard: 'GP Kothapally', defaultLocality: 'Kothapally Village', localityType: 'rural_village' },
    { userId: userByUid['demo-citizen-3'].id, preferredLanguage: 'hi', defaultWard: 'Ward 8', defaultLocality: 'Secunderabad', localityType: 'urban_municipal' },
  ]);

  const insertedOfficers = await db
    .insert(officers)
    .values([
      { userId: userByUid['demo-officer-rb'].id, departmentId: deptByCode['R_AND_B'].id, employeeCode: 'RB-1042', designation: 'Executive Engineer', jurisdictionZone: 'North Corridor', jurisdictionType: 'highway_major', isSenior: true },
      { userId: userByUid['demo-officer-pr'].id, departmentId: deptByCode['PANCHAYAT'].id, employeeCode: 'PR-2018', designation: 'Panchayat Development Officer', jurisdictionZone: 'Kothapally Mandal', jurisdictionType: 'rural_village', isSenior: false },
      { userId: userByUid['demo-officer-ws'].id, departmentId: deptByCode['WATER'].id, employeeCode: 'WS-3091', designation: 'Assistant Engineer (Water)', jurisdictionZone: 'West Zone', jurisdictionType: 'all', isSenior: false },
      { userId: userByUid['demo-officer-el'].id, departmentId: deptByCode['ELEC'].id, employeeCode: 'EL-4105', designation: 'Junior Engineer (Power)', jurisdictionZone: 'Central Zone', jurisdictionType: 'all', isSenior: true },
      { userId: userByUid['demo-officer-mu'].id, departmentId: deptByCode['MUNICIPAL'].id, employeeCode: 'MU-5120', designation: 'Sanitation Inspector', jurisdictionZone: 'Ward 8 & 14', jurisdictionType: 'urban_municipal', isSenior: false },
    ])
    .returning();

  const officerByCode = Object.fromEntries(insertedOfficers.map((o) => [o.employeeCode, o]));

  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000);
  const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600 * 1000);

  // 6. Seed Demo Complaints (clearly marked isDemo: true)
  const demoComplaintsData = [
    {
      referenceNumber: 'CRV-2026-1001',
      citizenId: userByUid['demo-citizen-2'].id,
      title: 'Damaged internal road in Kothapally village',
      originalText: 'Our village road in Kothapally near the panchayat office is badly damaged with deep potholes making tractor and school bus movement dangerous.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['roads-infrastructure'].id,
      initialAiDepartmentId: deptByCode['R_AND_B'].id,
      assignedDepartmentId: deptByCode['PANCHAYAT'].id,
      assignedOfficerId: officerByCode['PR-2018'].id,
      submissionChannel: 'text',
      status: 'in_progress',
      priority: 'high',
      priorityReasons: ['Affects school bus safety and daily rural access', 'Multiple deep potholes reported'],
      confidenceScore: 0.84,
      routingBasis: 'officer_corrected',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: false,
      slaDeadlineAt: hoursFromNow(18),
      assignedAt: hoursAgo(30),
      addressLabel: 'Near Gram Panchayat Office, Kothapally Village',
      localityType: 'rural_village',
      wardOrVillage: 'Kothapally GP',
      latitude: 17.5124,
      longitude: 78.2912,
      isDemo: true,
      createdAt: hoursAgo(34),
    },
    {
      referenceNumber: 'CRV-2026-1002',
      citizenId: userByUid['demo-citizen-2'].id,
      title: 'Telugu voice report: Drinking water pipeline leakage',
      originalText: 'మా గ్రామంలో ప్రధాన తాగునీటి పైప్‌లైన్ పగిలిపోయింది. రోడ్డు మొత్తం నీళ్లు నిలిచిపోయాయి.',
      originalLanguage: 'te',
      translatedText: 'The main drinking water pipeline in our village has burst and water is flooding the entire street.',
      categoryId: catBySlug['water-supply'].id,
      initialAiDepartmentId: deptByCode['WATER'].id,
      assignedDepartmentId: deptByCode['WATER'].id,
      assignedOfficerId: officerByCode['WS-3091'].id,
      submissionChannel: 'voice',
      status: 'assigned',
      priority: 'critical',
      priorityReasons: ['Active potable water loss', 'Flooding affecting public roadway'],
      confidenceScore: 0.93,
      routingBasis: 'ai_model',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: true,
      slaDeadlineAt: hoursAgo(6),
      assignedAt: hoursAgo(20),
      addressLabel: 'Main Tank Road, Kothapally',
      localityType: 'rural_village',
      wardOrVillage: 'Kothapally GP',
      latitude: 17.5182,
      longitude: 78.2981,
      isDemo: true,
      createdAt: hoursAgo(22),
    },
    {
      referenceNumber: 'CRV-2026-1003',
      citizenId: userByUid['demo-citizen-1'].id,
      title: 'Overflowing stormwater drain on Madhapur 100ft road',
      originalText: 'The stormwater drain outside Metro Pillar 1720 in Madhapur has been overflowing with sewage water since yesterday morning.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['drainage-sewage'].id,
      initialAiDepartmentId: deptByCode['DRAIN'].id,
      assignedDepartmentId: deptByCode['DRAIN'].id,
      assignedOfficerId: officerByCode['MU-5120'].id,
      submissionChannel: 'image',
      status: 'in_progress',
      priority: 'high',
      priorityReasons: ['Sewage overflow on busy pedestrian corridor', 'Potential public health hazard'],
      confidenceScore: 0.91,
      routingBasis: 'jurisdiction_mapping',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: false,
      slaDeadlineAt: hoursFromNow(14),
      assignedAt: hoursAgo(12),
      addressLabel: 'Metro Pillar 1720, Madhapur',
      localityType: 'urban_municipal',
      wardOrVillage: 'Ward 14',
      latitude: 17.4485,
      longitude: 78.3908,
      isDemo: true,
      createdAt: hoursAgo(14),
    },
    {
      referenceNumber: 'CRV-2026-1004',
      citizenId: userByUid['demo-citizen-3'].id,
      title: 'Duplicate report: Sewage overflow near Metro Pillar 1720',
      originalText: 'मधपुर मेट्रो पिलर 1720 के पास नाली का गंदा पानी सड़क पर बह रहा है और बहुत बदबू आ रही है।',
      originalLanguage: 'hi',
      translatedText: 'Dirty drain water is overflowing onto the road near Madhapur Metro Pillar 1720 with severe foul odor.',
      categoryId: catBySlug['drainage-sewage'].id,
      initialAiDepartmentId: deptByCode['DRAIN'].id,
      assignedDepartmentId: deptByCode['DRAIN'].id,
      assignedOfficerId: officerByCode['MU-5120'].id,
      submissionChannel: 'text',
      status: 'assigned',
      priority: 'high',
      priorityReasons: ['Linked to nearby duplicate complaint cluster', 'Health risk along main road'],
      confidenceScore: 0.89,
      routingBasis: 'ai_model',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: false,
      slaDeadlineAt: hoursFromNow(20),
      assignedAt: hoursAgo(6),
      addressLabel: 'Madhapur Main Road, Pillar 1720',
      localityType: 'urban_municipal',
      wardOrVillage: 'Ward 14',
      latitude: 17.4488,
      longitude: 78.3911,
      isDemo: true,
      createdAt: hoursAgo(8),
    },
    {
      referenceNumber: 'CRV-2026-1005',
      citizenId: userByUid['demo-citizen-1'].id,
      title: 'Sparking transformer near Ward 8 elementary school',
      originalText: 'Live electrical sparks were seen from the pole-mounted transformer beside Ward 8 government school gate.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['electricity'].id,
      initialAiDepartmentId: deptByCode['ELEC'].id,
      assignedDepartmentId: deptByCode['ELEC'].id,
      assignedOfficerId: officerByCode['EL-4105'].id,
      submissionChannel: 'camera',
      status: 'escalated',
      priority: 'critical',
      priorityReasons: ['Immediate electrocution and fire safety hazard', 'Adjacent to government school'],
      confidenceScore: 0.96,
      routingBasis: 'ai_model',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: true,
      slaDeadlineAt: hoursAgo(4),
      assignedAt: hoursAgo(18),
      addressLabel: 'Govt Primary School Gate, Ward 8',
      localityType: 'urban_municipal',
      wardOrVillage: 'Ward 8',
      latitude: 17.4399,
      longitude: 78.4983,
      isDemo: true,
      createdAt: hoursAgo(20),
    },
    {
      referenceNumber: 'CRV-2026-1006',
      citizenId: userByUid['demo-citizen-3'].id,
      title: 'Uncollected garbage dump behind Secunderabad market',
      originalText: 'Garbage has not been cleared behind the vegetable market for four days and stray animals are scattering waste.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['garbage-sanitation'].id,
      initialAiDepartmentId: deptByCode['MUNICIPAL'].id,
      assignedDepartmentId: deptByCode['MUNICIPAL'].id,
      assignedOfficerId: officerByCode['MU-5120'].id,
      submissionChannel: 'image',
      status: 'resolved_pending_verification',
      priority: 'medium',
      priorityReasons: ['Four days of accumulated solid waste near market'],
      confidenceScore: 0.92,
      routingBasis: 'jurisdiction_mapping',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: false,
      slaDeadlineAt: hoursFromNow(10),
      assignedAt: hoursAgo(50),
      resolvedAt: hoursAgo(4),
      addressLabel: 'Vegetable Market Lane, Ward 8',
      localityType: 'urban_municipal',
      wardOrVillage: 'Ward 8',
      latitude: 17.4412,
      longitude: 78.5015,
      isDemo: true,
      createdAt: hoursAgo(54),
    },
    {
      referenceNumber: 'CRV-2026-1007',
      citizenId: userByUid['demo-citizen-1'].id,
      title: 'Non-functional streetlights along Jubilee Enclave',
      originalText: 'Twelve consecutive streetlights are off along the residential stretch creating night safety risks.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['electricity'].id,
      initialAiDepartmentId: deptByCode['ELEC'].id,
      assignedDepartmentId: deptByCode['ELEC'].id,
      assignedOfficerId: officerByCode['EL-4105'].id,
      submissionChannel: 'text',
      status: 'closed',
      priority: 'medium',
      priorityReasons: ['Night-time pedestrian visibility affected'],
      confidenceScore: 0.88,
      routingBasis: 'ai_model',
      needsHumanReview: false,
      aiStatus: 'completed',
      isOverdue: false,
      slaDeadlineAt: hoursAgo(24),
      assignedAt: hoursAgo(96),
      resolvedAt: hoursAgo(40),
      closedAt: hoursAgo(28),
      addressLabel: 'Jubilee Enclave Road, Ward 14',
      localityType: 'urban_municipal',
      wardOrVillage: 'Ward 14',
      latitude: 17.4541,
      longitude: 78.3821,
      isDemo: true,
      createdAt: hoursAgo(102),
    },
    {
      referenceNumber: 'CRV-2026-1008',
      citizenId: userByUid['demo-citizen-2'].id,
      title: 'Broken culvert on rural village link road',
      originalText: 'The small culvert connecting Mallampet village ward 2 to the bus stop has cracked slabs and needs urgent repair.',
      originalLanguage: 'en',
      translatedText: null,
      categoryId: catBySlug['roads-infrastructure'].id,
      initialAiDepartmentId: deptByCode['R_AND_B'].id,
      assignedDepartmentId: deptByCode['R_AND_B'].id,
      assignedOfficerId: officerByCode['RB-1042'].id,
      submissionChannel: 'text',
      status: 'under_review',
      priority: 'high',
      priorityReasons: ['Structural crack on village link road culvert'],
      confidenceScore: 0.62,
      routingBasis: 'ai_model',
      needsHumanReview: true,
      aiStatus: 'low_confidence',
      isOverdue: false,
      slaDeadlineAt: hoursFromNow(40),
      assignedAt: hoursAgo(4),
      addressLabel: 'Mallampet Village Link Road',
      localityType: 'rural_village',
      wardOrVillage: 'Mallampet GP',
      latitude: 17.5294,
      longitude: 78.3168,
      isDemo: true,
      createdAt: hoursAgo(5),
    },
  ];

  const insertedComplaints = await db.insert(complaints).values(demoComplaintsData).returning();
  const cByRef = Object.fromEntries(insertedComplaints.map((c) => [c.referenceNumber, c]));

  // 7. AI Predictions history for each demo complaint
  await db.insert(aiPredictions).values(
    insertedComplaints.map((c) => ({
      complaintId: c.id,
      modelName: 'gemini-helium',
      detectedLanguage: c.originalLanguage,
      translatedText: c.translatedText,
      predictedCategoryId: c.categoryId,
      predictedDepartmentId: c.initialAiDepartmentId,
      confidenceScore: c.confidenceScore,
      priorityRecommendation: c.priority,
      priorityReasons: c.priorityReasons,
      keywords:
        c.referenceNumber === 'CRV-2026-1001'
          ? ['village road', 'panchayat', 'potholes', 'damaged']
          : c.referenceNumber === 'CRV-2026-1008'
            ? ['village', 'culvert', 'link road', 'rural']
            : [c.localityType, c.submissionChannel],
      reasoningSummary:
        c.referenceNumber === 'CRV-2026-1001'
          ? 'Initial model classified road damage under Roads and Buildings Department before officer jurisdiction correction to Panchayat Raj.'
          : c.needsHumanReview
            ? 'Confidence below automatic routing threshold due to rural vs. district road ambiguity; flagged for human review.'
            : 'Classified from multilingual complaint text and verified department jurisdiction rules.',
      routingBasis: c.routingBasis === 'officer_corrected' ? 'ai_model' : c.routingBasis,
      rawStatus: c.aiStatus,
    })),
  );

  // 8. Core Innovation Seed: One APPROVED correction + One PENDING correction for judges to review!
  await db.insert(routingFeedback).values([
    {
      complaintId: cByRef['CRV-2026-1001'].id,
      categoryId: catBySlug['roads-infrastructure'].id,
      originalDepartmentId: deptByCode['R_AND_B'].id,
      correctedDepartmentId: deptByCode['PANCHAYAT'].id,
      officerId: officerByCode['RB-1042'].id,
      correctionReason:
        'Internal village roads inside Gram Panchayat boundaries are maintained by the Panchayat Raj Department, not Roads & Buildings.',
      confidenceBefore: 0.84,
      confidenceAfter: 0.94,
      approvalStatus: 'approved',
      reviewedAt: hoursAgo(20),
      adminNote: 'Verified rural jurisdiction rule. Approved for self-correcting routing.',
      localityType: 'rural_village',
      keywords: ['village road', 'gram panchayat', 'panchayat', 'rural road', 'potholes'],
      complaintSnippet: 'Our village road in Kothapally near the panchayat office is badly damaged with deep potholes.',
      timesApplied: 2,
    },
    {
      complaintId: cByRef['CRV-2026-1008'].id,
      categoryId: catBySlug['roads-infrastructure'].id,
      originalDepartmentId: deptByCode['R_AND_B'].id,
      correctedDepartmentId: deptByCode['PANCHAYAT'].id,
      officerId: officerByCode['RB-1042'].id,
      correctionReason:
        'Mallampet village link road culvert is a rural asset under Panchayat Raj Engineering Division.',
      confidenceBefore: 0.62,
      confidenceAfter: 0.91,
      approvalStatus: 'pending',
      localityType: 'rural_village',
      keywords: ['culvert', 'village link road', 'rural', 'mallampet'],
      complaintSnippet: 'Broken culvert connecting Mallampet village ward 2 to the bus stop.',
      timesApplied: 0,
    },
  ]);

  // 9. Duplicate Complaint Group (CRV-2026-1003 & CRV-2026-1004)
  const [dupGroup] = await db
    .insert(duplicateGroups)
    .values({
      canonicalComplaintId: cByRef['CRV-2026-1003'].id,
      categoryId: catBySlug['drainage-sewage'].id,
      title: 'Madhapur Pillar 1720 Sewage Overflow',
      summary: 'Cross-lingual duplicate reports (English + Hindi) located 45m apart describing the same overflowing drain.',
      similarityScore: 0.89,
      confirmationStatus: 'pending',
    })
    .returning();

  await db.insert(duplicateGroupMembers).values([
    { groupId: dupGroup.id, complaintId: cByRef['CRV-2026-1003'].id, similarityScore: 1.0, distanceKm: 0, isCanonical: true },
    { groupId: dupGroup.id, complaintId: cByRef['CRV-2026-1004'].id, similarityScore: 0.89, distanceKm: 0.045, isCanonical: false },
  ]);

  // 10. Status History
  await db.insert(complaintStatusHistory).values([
    {
      complaintId: cByRef['CRV-2026-1001'].id,
      previousStatus: null,
      newStatus: 'submitted',
      newDepartmentId: deptByCode['R_AND_B'].id,
      note: 'Initial AI routing assigned Roads and Buildings Department.',
      createdAt: hoursAgo(34),
    },
    {
      complaintId: cByRef['CRV-2026-1001'].id,
      previousStatus: 'submitted',
      newStatus: 'assigned',
      previousDepartmentId: deptByCode['R_AND_B'].id,
      newDepartmentId: deptByCode['PANCHAYAT'].id,
      note: 'Officer corrected routing to Panchayat Raj Department (village road jurisdiction).',
      createdAt: hoursAgo(30),
    },
    {
      complaintId: cByRef['CRV-2026-1001'].id,
      previousStatus: 'assigned',
      newStatus: 'in_progress',
      newDepartmentId: deptByCode['PANCHAYAT'].id,
      note: 'Field inspection completed; patch repair material dispatched.',
      createdAt: hoursAgo(12),
    },
    {
      complaintId: cByRef['CRV-2026-1005'].id,
      previousStatus: 'assigned',
      newStatus: 'escalated',
      newDepartmentId: deptByCode['ELEC'].id,
      note: 'Auto-escalated after exceeding 12-hour critical SLA window.',
      createdAt: hoursAgo(4),
    },
  ]);

  // 11. Escalation Records
  const criticalRule = (await db.select().from(escalationRules).where(eq(escalationRules.priority, 'critical')).limit(1))[0];
  await db.insert(escalationRecords).values([
    {
      complaintId: cByRef['CRV-2026-1005'].id,
      ruleId: criticalRule?.id ?? null,
      fromOfficerId: officerByCode['EL-4105'].id,
      toDepartmentId: deptByCode['ELEC'].id,
      reason: 'Critical safety complaint exceeded 12-hour SLA deadline without resolution verification.',
      escalationLevel: 1,
      status: 'active',
      escalatedAt: hoursAgo(4),
    },
  ]);

  // 12. Resolution Record (pending citizen verification)
  await db.insert(resolutionRecords).values([
    {
      complaintId: cByRef['CRV-2026-1006'].id,
      officerId: officerByCode['MU-5120'].id,
      resolutionNotes: 'Sanitation truck cleared accumulated waste behind Ward 8 market and applied bleaching powder.',
      evidenceMediaIds: [],
      markedResolvedAt: hoursAgo(4),
      verificationStatus: 'pending',
    },
    {
      complaintId: cByRef['CRV-2026-1007'].id,
      officerId: officerByCode['EL-4105'].id,
      resolutionNotes: 'Replaced feeder timer relay and restored all 12 LED streetlight fixtures.',
      evidenceMediaIds: [],
      markedResolvedAt: hoursAgo(40),
      verificationStatus: 'confirmed',
      citizenVerifiedAt: hoursAgo(28),
    },
  ]);

  // 13. Notifications
  await db.insert(notifications).values([
    {
      userId: userByUid['demo-citizen-2'].id,
      complaintId: cByRef['CRV-2026-1001'].id,
      title: 'Complaint re-routed to Panchayat Raj Department',
      message: 'Your village road grievance (CRV-2026-1001) was verified and routed to the Panchayat Raj Department for action.',
      notificationType: 'routing_correction',
    },
    {
      userId: userByUid['demo-citizen-3'].id,
      complaintId: cByRef['CRV-2026-1006'].id,
      title: 'Please verify resolution',
      message: 'Sanitation Inspector marked CRV-2026-1006 as resolved. Confirm if the garbage issue has been cleared.',
      notificationType: 'verification',
    },
  ]);

  // 14. Audit Logs
  await db.insert(auditLogs).values([
    {
      actorRole: 'system',
      action: 'SEED_DEMO_DATASET',
      entityType: 'system',
      entityId: 'initial-seed',
      details: { note: 'Synthetic demonstration complaints seeded with is_demo=true for evaluation.' },
    },
    {
      actorUserId: userByUid['demo-officer-rb'].id,
      actorRole: 'officer',
      action: 'ROUTING_CORRECTION_SUBMITTED',
      entityType: 'complaint',
      entityId: cByRef['CRV-2026-1001'].referenceNumber,
      details: { from: 'R_AND_B', to: 'PANCHAYAT', approvalStatus: 'approved' },
    },
  ]);

  await ensureDepartmentsAndCategoriesSynced();
  console.log('CivicResolve seed completed successfully.');
}
