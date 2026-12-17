const { z } = require('zod');
const { AppError } = require('../utils/errors');
const { parsePlannedTimeToMysqlTime } = require('../utils/time');

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalCoord = (min, max) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
    z.number().finite().min(min).max(max).nullable().optional()
  );

const safeHttpUrl = z.preprocess(
  (v) => (v === null || v === undefined ? '' : String(v).trim()),
  z
    .string()
    .max(500)
    .refine((s) => s === '' || /^https?:\/\//i.test(s), 'Maps URL must start with http:// or https://')
    .optional()
);

const plannedTimeSchema = z
  .string()
  .trim()
  .min(1, 'Planned time is required.')
  .max(32)
  .refine((val) => parsePlannedTimeToMysqlTime(val) !== null, {
    message: 'Planned time must be a valid time (e.g. "7:30 PM" or "19:30").'
  });

const validatePairedCoords = (obj, ctx) => {
  const hasLat = obj.latitude !== null && obj.latitude !== undefined;
  const hasLng = obj.longitude !== null && obj.longitude !== undefined;
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Both latitude and longitude must be provided together.',
      path: ['latitude']
    });
  }
};

const schemas = {
  register: z.object({
    name: z.string().trim().min(2, 'Please enter your full name (at least 2 characters).').max(100),
    mobile: z.string().trim().min(7, 'Please enter a valid mobile number.').max(20),
    email: z.string().trim().email('Invalid email format.').max(150).optional().or(z.literal(''))
  }),
  login: z.object({
    mobile: z.string().trim().min(5, 'Please enter your mobile number.').max(20),
    passcode: z.string().max(128).optional().default('')
  }),
  refresh: z.object({
    refreshToken: z.string().trim().min(10).max(512).optional()
  }),
  logout: z.object({
    refreshToken: z.string().trim().max(512).optional().default('')
  }),
  changePasscode: z.object({
    currentPasscode: z.string().min(1, 'Current passcode is required.').max(128),
    newPasscode: z.string().min(6, 'New passcode must be at least 6 characters.').max(128)
  }),
  house: z
    .object({
      name: z.string().trim().min(2, 'House/family name is required.').max(150),
      hostName: z.string().trim().max(120).optional(),
      address: z.string().trim().min(4, 'Full house address is required.').max(500),
      contact: z.string().trim().max(25).optional().default(''),
      latitude: optionalCoord(-90, 90),
      longitude: optionalCoord(-180, 180),
      mapsUrl: safeHttpUrl,
      notes: z.string().trim().max(1000).optional().default(''),
      event_id: z.coerce.number().int().positive().optional()
    })
    .superRefine(validatePairedCoords),
  houseUpdate: z
    .object({
      name: z.string().trim().min(2).max(150).optional(),
      hostName: z.string().trim().max(120).optional(),
      address: z.string().trim().min(4).max(500).optional(),
      contact: z.string().trim().max(25).optional(),
      latitude: optionalCoord(-90, 90),
      longitude: optionalCoord(-180, 180),
      mapsUrl: safeHttpUrl,
      notes: z.string().trim().max(1000).optional(),
      event_id: z.coerce.number().int().positive().optional()
    })
    .superRefine(validatePairedCoords),
  scheduleCreate: z.object({
    event_id: z.coerce.number().int().positive().optional(),
    house_id: z.coerce.number().int().positive('Please select a valid house.'),
    date: z.string().regex(dateRegex, 'Date must be in YYYY-MM-DD format.'),
    planned_time: plannedTimeSchema,
    sequence: z.coerce.number().int().min(1).max(500).optional()
  }),
  scheduleUpdate: z.object({
    date: z.string().regex(dateRegex, 'Date must be in YYYY-MM-DD format.').optional(),
    planned_time: plannedTimeSchema.optional(),
    sequence: z.coerce.number().int().min(1).max(500).optional(),
    status: z.enum(['SCHEDULED', 'CURRENT', 'COMPLETED', 'SKIPPED', 'RESCHEDULED']).optional(),
    reason: z.string().trim().max(300).optional()
  }),
  scheduleReorder: z.object({
    event_id: z.coerce.number().int().positive().optional(),
    date: z.string().regex(dateRegex, 'Date must be in YYYY-MM-DD format.'),
    orderedIds: z.array(z.coerce.number().int().positive()).min(1, 'Provide schedule IDs to reorder.')
  }),
  scheduleSkip: z.object({
    reason: z.string().trim().min(2, 'Please provide a reason for skipping this house.').max(300)
  }),
  scheduleReschedule: z.object({
    newDate: z.string().regex(dateRegex, 'New date must be YYYY-MM-DD format.'),
    newTime: plannedTimeSchema,
    reason: z.string().trim().min(2, 'Please provide a reschedule reason.').max(300)
  }),
  currentHouseUpdate: z
    .object({
      event_id: z.coerce.number().int().positive().optional(),
      house_id: z.coerce.number().int().positive().optional().nullable(),
      status: z
        .enum(['STARTING SOON', 'AT HOUSE', 'MOVING', 'BREAK', 'COMPLETED FOR TODAY'])
        .optional(),
      note: z.string().trim().max(400).optional().default(''),
      latitude: optionalCoord(-90, 90),
      longitude: optionalCoord(-180, 180),
      date: z.string().regex(dateRegex).optional(),
      newHouse: z
        .object({
          name: z.string().trim().min(2).max(150),
          hostName: z.string().trim().max(120).optional(),
          address: z.string().trim().min(4).max(500),
          contact: z.string().trim().max(25).optional().default(''),
          latitude: optionalCoord(-90, 90),
          longitude: optionalCoord(-180, 180),
          mapsUrl: safeHttpUrl
        })
        .optional()
        .nullable()
    })
    .superRefine(validatePairedCoords),
  eventCreate: z.object({
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional().default(''),
    area_label: z.string().trim().max(200).optional().default(''),
    event_date: z.string().regex(dateRegex, 'event_date must be YYYY-MM-DD'),
    start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'start_time must be HH:MM or HH:MM:SS').optional(),
    timezone: z.string().trim().max(64).optional().default('Asia/Kolkata')
  }),
  eventUpdate: z.object({
    name: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(1000).optional(),
    area_label: z.string().trim().max(200).optional(),
    event_date: z.string().regex(dateRegex, 'event_date must be YYYY-MM-DD').optional(),
    start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'start_time must be HH:MM or HH:MM:SS').optional(),
    timezone: z.string().trim().max(64).optional()
  }),
  eventStart: z.object({
    house_id: z.coerce.number().int().positive().optional().nullable(),
    note: z.string().trim().max(400).optional().default('')
  }),
  eventReason: z.object({
    reason: z.string().trim().min(2, 'Please provide a reason.').max(300)
  }),
  eventReset: z.object({
    confirmPhrase: z.literal('RESET EVENT', {
      errorMap: () => ({ message: 'Type RESET EVENT to confirm resetting this carol event.' })
    })
  }),
  postCreate: z
    .object({
      message: z.string().trim().min(1, 'Please write a message to post.').max(400),
      latitude: optionalCoord(-90, 90),
      longitude: optionalCoord(-180, 180),
      is_pickup_tag: z.boolean().optional().default(false)
    })
    .superRefine(validatePairedCoords),
  postReport: z.object({
    reason: z.string().trim().min(3, 'Please specify why you are reporting this post.').max(300)
  }),
  postModerate: z.object({
    status: z.enum(['ACTIVE', 'HIDDEN', 'DELETED']),
    moderation_note: z.string().trim().max(300).optional().default('')
  }),
  pickupCreate: z
    .object({
      message: z.string().trim().min(2, 'Please describe your pickup location or message.').max(400),
      people_count: z.coerce.number().int().min(1).max(30).default(1),
      latitude: optionalCoord(-90, 90),
      longitude: optionalCoord(-180, 180),
      alsoPostToFeed: z.boolean().optional().default(true)
    })
    .superRefine(validatePairedCoords),
  pickupStatusUpdate: z.object({
    status: z.enum(['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'pending', 'handled'])
  }),
  announcementCreate: z.object({
    title: z.string().trim().max(160).optional().default(''),
    message: z.string().trim().min(2, 'Announcement message cannot be empty.').max(800),
    priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).optional().default('IMPORTANT'),
    status: z.enum(['DRAFT', 'PUBLISHED', 'EXPIRED', 'ARCHIVED']).optional().default('PUBLISHED'),
    is_pinned: z.boolean().optional().default(false),
    expires_at: z.string().datetime().optional().nullable()
  }),
  announcementUpdate: z.object({
    title: z.string().trim().max(160).optional(),
    message: z.string().trim().min(2).max(800).optional(),
    priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).optional(),
    status: z.enum(['DRAFT', 'PUBLISHED', 'EXPIRED', 'ARCHIVED']).optional(),
    is_pinned: z.boolean().optional(),
    expires_at: z.string().datetime().optional().nullable()
  }),
  coordinatorCreate: z.object({
    name: z.string().trim().min(2).max(100),
    mobile: z.string().trim().min(7).max(20),
    passcode: z.string().trim().min(6, 'Passcode must be at least 6 characters.').max(128)
  }),
  userAdminPatch: z.object({
    active: z.boolean().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
    role: z.enum(['user', 'coordinator', 'admin', 'USER', 'COORDINATOR', 'ADMIN']).optional(),
    name: z.string().trim().min(2).max(100).optional(),
    passcode: z.string().trim().min(6).max(128).optional()
  }),
  settingsUpdate: z.object({
    churchName: z.string().trim().min(2).max(150).optional(),
    carolGroupName: z.string().trim().min(2).max(150).optional(),
    area: z.string().trim().min(2).max(200).optional(),
    timezone: z.string().trim().min(2).max(64).optional(),
    activeParticipantCount: z.coerce.number().int().min(0).max(5000).optional()
  })
};

function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          firstIssue?.message || 'Invalid request payload.',
          parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        )
      );
    }
    req.validatedBody = parsed.data;
    next();
  };
}

function parsePositiveId(raw, label = 'ID') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label}.`);
  }
  return num;
}

module.exports = {
  schemas,
  validateBody,
  parsePositiveId
};
