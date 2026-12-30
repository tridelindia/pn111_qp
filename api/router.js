const express = require('express');
const {
  getStationConfig,
  getAllSensorData,
  getAllSensorDatabyStation,
  getSensorDataByDate,
  getSensorDataByStationAndDate,
  getSensorDataByMultipleStationsAndDate,
  getHomeConfig,
  getMetrologicalData,
  checkUsername,
  loginUser,
  refreshSession,
  logoutUser,
  getCurrentUser,
  requestPasswordOtp,
  verifyPasswordOtp,
  resetPasswordWithOtp,
  checkEmail,
  addStation,
  editStation,
  insertSensorConfigs,
  getSensorConfig,
  updateSensorConfig,
  fetchDesignation,
  addDesignation,
  deleteDesignation,
  fetchRole,
  addRole,
  deleteRole,
  fetchUser,
  addUser,
  updateUser,
  deleteUser,
  getSensorDataForHealth,
  getLastSensorData,
  getAllNotifications,
  addNotification,
  deleteNotification,
  updateNotification,
  updateNotificationStatus,
  saveLogs,
  updateRole,
  resetPassword,
  UpdateHomeConfig,
  updateBins,
  getBins,
} = require('./controller');
const { addLogs, getLogs, getAppLogs } = require('./logger');
const {
  requireAuth,
  requirePermission,
  requireCsrfHeader,
  loginRateLimiter,
  authRateLimiter,
} = require('./middleware/security');

const router = express.Router();

// Public Authentication Routes
router.post('/auth/login', loginRateLimiter, loginUser);
router.post('/auth/refresh', authRateLimiter, requireCsrfHeader, refreshSession);
router.post('/auth/logout', authRateLimiter, requireCsrfHeader, logoutUser);
router.get('/auth/me', requireAuth, getCurrentUser);
router.post('/auth/forgot-password/request-otp', authRateLimiter, requestPasswordOtp);
router.post('/auth/forgot-password/verify-otp', authRateLimiter, verifyPasswordOtp);
router.post('/auth/forgot-password/reset', authRateLimiter, resetPasswordWithOtp);

// Legacy login route alias (secured with rate limiter & returns tokens)
router.post('/users/login', loginRateLimiter, loginUser);

// Protected Read Routes (any authenticated user)
router.get('/getStationConfig', requireAuth, getStationConfig);
router.get('/getAllSensorData', requireAuth, getAllSensorData);
router.get('/getAllSensorDatabyStation/:stationId', requireAuth, getAllSensorDatabyStation);
router.get('/getSensorDataByDate', requireAuth, getSensorDataByDate);
router.get('/getSensorDataByStationAndDate', requireAuth, getSensorDataByStationAndDate);
router.get('/getSensorDataByMultipleStationsAndDate', requireAuth, getSensorDataByMultipleStationsAndDate);
router.get('/getMetrologicalData', requireAuth, getMetrologicalData);
router.get('/getHomeConfig', requireAuth, getHomeConfig);
router.get('/getSensorConfig', requireAuth, getSensorConfig);
router.get('/getBin', requireAuth, getBins);
router.get('/getHealthData', requireAuth, getSensorDataForHealth);
router.get('/getLastSensorData', requireAuth, getLastSensorData);
router.get('/getAllNotifications', requireAuth, getAllNotifications);

// Protected Settings & Station Mutation Routes
router.post('/addStation', requireAuth, requirePermission('Settings', 'write'), addStation);
router.post('/editStation', requireAuth, requirePermission('Settings', 'write'), editStation);
router.post('/savesensorconfig', requireAuth, requirePermission('Settings', 'write'), insertSensorConfigs);
router.post('/updateSensor', requireAuth, requirePermission('Settings', 'write'), updateSensorConfig);
router.put('/updateHomeconfig', requireAuth, requirePermission('Settings', 'write'), UpdateHomeConfig);
router.post('/updatebinss', requireAuth, requirePermission('Settings', 'write'), updateBins);

// Protected User Management Routes
router.get('/designations', requireAuth, requirePermission('User Management', 'read'), fetchDesignation);
router.post('/designations', requireAuth, requirePermission('User Management', 'write'), addDesignation);
router.delete('/designations/:id', requireAuth, requirePermission('User Management', 'write'), deleteDesignation);

router.get('/roles', requireAuth, requirePermission('User Management', 'read'), fetchRole);
router.post('/roles/add', requireAuth, requirePermission('User Management', 'write'), addRole);
router.put('/roles/updaterole/:name', requireAuth, requirePermission('User Management', 'write'), updateRole);
router.delete('/roles/name/:name', requireAuth, requirePermission('User Management', 'write'), deleteRole);

router.get('/users/check-username', requireAuth, requirePermission('User Management', 'read'), checkUsername);
router.get('/users/check-email', requireAuth, requirePermission('User Management', 'read'), checkEmail);
router.get('/users', requireAuth, requirePermission('User Management', 'read'), fetchUser);
router.post('/users', requireAuth, requirePermission('User Management', 'write'), addUser);
router.put('/users/:id', requireAuth, requirePermission('User Management', 'write'), updateUser);
router.delete('/users/:id', requireAuth, requirePermission('User Management', 'write'), deleteUser);
router.post('/users/resetPassword', requireAuth, requirePermission('User Management', 'write'), resetPassword);

// Protected Notification Mutation Routes
router.post('/addNotification', requireAuth, requirePermission('Notification', 'write'), addNotification);
router.delete('/deleteNotification/:id', requireAuth, requirePermission('Notification', 'write'), deleteNotification);
router.put('/updateNotification/:id', requireAuth, requirePermission('Notification', 'write'), updateNotification);
router.put('/updateNotificationStatus/:id', requireAuth, requirePermission('Notification', 'write'), updateNotificationStatus);

// Protected Activity Log Routes
router.post('/logs', requireAuth, addLogs);
router.get('/logs', requireAuth, requirePermission('User Management', 'read'), getLogs);
router.get('/logs/app', requireAuth, requirePermission('User Management', 'read'), getAppLogs);
router.post('/saveLogs', requireAuth, saveLogs);

module.exports = router;
