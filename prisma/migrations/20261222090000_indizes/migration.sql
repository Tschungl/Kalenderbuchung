-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE INDEX "ApiKey_organizationId_idx" ON "ApiKey"("organizationId");

-- CreateIndex
CREATE INDEX "Attendee_bookingId_idx" ON "Attendee"("bookingId");

-- CreateIndex
CREATE INDEX "Booking_organizationId_startTime_idx" ON "Booking"("organizationId", "startTime");

-- CreateIndex
CREATE INDEX "Booking_organizationId_endTime_idx" ON "Booking"("organizationId", "endTime");

-- CreateIndex
CREATE INDEX "Booking_organizationId_createdAt_idx" ON "Booking"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_eventTypeId_status_startTime_idx" ON "Booking"("eventTypeId", "status", "startTime");

-- CreateIndex
CREATE INDEX "Booking_rescheduledFromId_idx" ON "Booking"("rescheduledFromId");

-- CreateIndex
CREATE INDEX "EventTypeHost_userId_idx" ON "EventTypeHost"("userId");

-- CreateIndex
CREATE INDEX "Invitation_organizationId_idx" ON "Invitation"("organizationId");

-- CreateIndex
CREATE INDEX "Membership_organizationId_idx" ON "Membership"("organizationId");

-- CreateIndex
CREATE INDEX "Negotiation_eventTypeId_idx" ON "Negotiation"("eventTypeId");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Webhook_organizationId_idx" ON "Webhook"("organizationId");

