import { 
  users, businesses, nominations, votes, specialNominations, specialVotes, 
  sponsors, campaignSettings, sponsorAnalytics, sponsorEngagementEvents,
  type User, type InsertUser, type Business, type InsertBusiness,
  type Nomination, type InsertNomination, type Vote, type InsertVote,
  type SpecialNomination, type InsertSpecialNomination,
  type SpecialVote, type InsertSpecialVote, type Sponsor, type InsertSponsor,
  type SponsorAnalytics, type InsertSponsorAnalytics,
  type SponsorEngagementEvent, type InsertSponsorEngagementEvent,
  type CampaignSettings
} from "@shared/schema";
import { db } from "../server/db";
import { eq, desc, and, sql, count } from "drizzle-orm";

export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  // Businesses
  getBusiness(id: string): Promise<Business | undefined>;
  getBusinessByNameAndCategory(name: string, category: string): Promise<Business | undefined>;
  createBusiness(business: InsertBusiness): Promise<Business>;
  getBusinessesByCategory(category: string): Promise<Business[]>;
  getAllBusinesses(): Promise<Business[]>;
  claimBusiness(id: string, claimCode: string): Promise<Business | undefined>;

  // Nominations
  createNomination(nomination: InsertNomination): Promise<Nomination>;
  getNominationsByBusiness(businessId: string): Promise<Nomination[]>;
  getRecentNominations(limit: number): Promise<(Nomination & { business: Business; user: User | null })[]>;
  approveNomination(id: string): Promise<void>;

  // Votes
  createVote(vote: InsertVote): Promise<Vote>;
  hasUserVotedInCategory(userId: string, category: string, date: Date): Promise<boolean>;
  getVoteCountByBusiness(businessId: string): Promise<number>;
  getLeaderboardByCategory(category: string): Promise<(Business & { voteCount: number })[]>;

  // Special nominations and votes
  createSpecialNomination(nomination: InsertSpecialNomination): Promise<SpecialNomination>;
  createSpecialVote(vote: InsertSpecialVote): Promise<SpecialVote>;
  hasUserVotedInSpecialAward(userId: string, awardType: string, date: Date): Promise<boolean>;
  getSpecialAwardLeaderboard(awardType: string): Promise<(Business & { voteCount: number })[]>;

  // Sponsors
  getSponsors(): Promise<Sponsor[]>;
  getSponsorsByTier(tier: string): Promise<Sponsor[]>;
  getCategorySponsor(category: string): Promise<Sponsor | undefined>;

  // Campaign settings
  getCampaignSettings(): Promise<CampaignSettings | undefined>;
  updateCampaignStats(): Promise<void>;

  // Sponsor analytics
  trackSponsorEngagement(event: InsertSponsorEngagementEvent): Promise<SponsorEngagementEvent>;
  getSponsorAnalytics(sponsorId: string, startDate?: Date, endDate?: Date): Promise<SponsorAnalytics[]>;
  getSponsorEngagementSummary(sponsorId: string, days?: number): Promise<{
    totalViews: number;
    totalClicks: number;
    categoryViews: number;
    dailyBreakdown: Array<{
      date: string;
      views: number;
      clicks: number;
      engagement: number;
    }>;
  }>;
  getAllSponsorsAnalytics(days?: number): Promise<Array<{
    sponsor: Sponsor;
    totalViews: number;
    totalClicks: number;
    categoryViews: number;
    engagementRate: number;
  }>>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getBusiness(id: string): Promise<Business | undefined> {
    const [business] = await db.select().from(businesses).where(eq(businesses.id, id));
    return business || undefined;
  }

  async getBusinessByNameAndCategory(name: string, category: string): Promise<Business | undefined> {
    const [business] = await db.select().from(businesses)
      .where(and(eq(businesses.name, name), eq(businesses.category, category as any)));
    return business || undefined;
  }

  async createBusiness(insertBusiness: InsertBusiness): Promise<Business> {
    const [business] = await db.insert(businesses).values({
      ...insertBusiness,
      claimCode: `LEGEND${Math.random().toString(36).substring(2, 8).toUpperCase()}`
    }).returning();
    return business;
  }

  async getBusinessesByCategory(category: string): Promise<Business[]> {
    return await db.select().from(businesses)
      .where(and(eq(businesses.category, category as any), eq(businesses.verified, true)))
      .orderBy(desc(businesses.createdAt));
  }

  async getAllBusinesses(): Promise<Business[]> {
    return await db.select().from(businesses)
      .where(eq(businesses.verified, true))
      .orderBy(desc(businesses.createdAt));
  }

  async claimBusiness(id: string, claimCode: string): Promise<Business | undefined> {
    const [business] = await db.update(businesses)
      .set({ claimed: true })
      .where(and(eq(businesses.id, id), eq(businesses.claimCode, claimCode)))
      .returning();
    return business || undefined;
  }

  async createNomination(insertNomination: InsertNomination): Promise<Nomination> {
    const [nomination] = await db.insert(nominations).values(insertNomination).returning();
    return nomination;
  }

  async getNominationsByBusiness(businessId: string): Promise<Nomination[]> {
    return await db.select().from(nominations)
      .where(eq(nominations.businessId, businessId))
      .orderBy(desc(nominations.createdAt));
  }

  async getRecentNominations(limit: number): Promise<(Nomination & { business: Business; user: User | null })[]> {
    const result = await db.select({
      id: nominations.id,
      businessId: nominations.businessId,
      userId: nominations.userId,
      reason: nominations.reason,
      approved: nominations.approved,
      createdAt: nominations.createdAt,
      business: businesses,
      user: users
    })
    .from(nominations)
    .leftJoin(businesses, eq(nominations.businessId, businesses.id))
    .leftJoin(users, eq(nominations.userId, users.id))
    .where(eq(nominations.approved, true))
    .orderBy(desc(nominations.createdAt))
    .limit(limit);

    return result.map(row => ({
      ...row,
      business: row.business!,
      user: row.user
    }));
  }

  async approveNomination(id: string): Promise<void> {
    await db.update(nominations)
      .set({ approved: true })
      .where(eq(nominations.id, id));
  }

  async createVote(insertVote: InsertVote): Promise<Vote> {
    const [vote] = await db.insert(votes).values(insertVote).returning();
    return vote;
  }

  async hasUserVotedInCategory(userId: string, category: string, date: Date): Promise<boolean> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const [result] = await db.select({ count: count() })
      .from(votes)
      .where(and(
        eq(votes.userId, userId),
        eq(votes.category, category as any),
        sql`${votes.createdAt} >= ${startOfDay}`,
        sql`${votes.createdAt} <= ${endOfDay}`
      ));

    return result.count > 0;
  }

  async getVoteCountByBusiness(businessId: string): Promise<number> {
    const [result] = await db.select({ count: count() })
      .from(votes)
      .where(eq(votes.businessId, businessId));
    return result.count;
  }

  async getLeaderboardByCategory(category: string): Promise<(Business & { voteCount: number })[]> {
    const result = await db.select({
      business: businesses,
      voteCount: count(votes.id)
    })
    .from(businesses)
    .leftJoin(votes, eq(businesses.id, votes.businessId))
    .where(and(eq(businesses.category, category as any), eq(businesses.verified, true)))
    .groupBy(businesses.id)
    .orderBy(desc(count(votes.id)));

    return result.map(row => ({
      ...row.business,
      voteCount: row.voteCount
    }));
  }

  async createSpecialNomination(insertSpecialNomination: InsertSpecialNomination): Promise<SpecialNomination> {
    const [nomination] = await db.insert(specialNominations).values(insertSpecialNomination).returning();
    return nomination;
  }

  async createSpecialVote(insertSpecialVote: InsertSpecialVote): Promise<SpecialVote> {
    const [vote] = await db.insert(specialVotes).values(insertSpecialVote).returning();
    return vote;
  }

  async hasUserVotedInSpecialAward(userId: string, awardType: string, date: Date): Promise<boolean> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const [result] = await db.select({ count: count() })
      .from(specialVotes)
      .where(and(
        eq(specialVotes.userId, userId),
        eq(specialVotes.awardType, awardType as any),
        sql`${specialVotes.createdAt} >= ${startOfDay}`,
        sql`${specialVotes.createdAt} <= ${endOfDay}`
      ));

    return result.count > 0;
  }

  async getSpecialAwardLeaderboard(awardType: string): Promise<(Business & { voteCount: number })[]> {
    const result = await db.select({
      business: businesses,
      voteCount: count(specialVotes.id)
    })
    .from(businesses)
    .leftJoin(specialVotes, eq(businesses.id, specialVotes.businessId))
    .leftJoin(specialNominations, and(
      eq(businesses.id, specialNominations.businessId),
      eq(specialNominations.awardType, awardType as any),
      eq(specialNominations.approved, true)
    ))
    .where(eq(businesses.verified, true))
    .groupBy(businesses.id)
    .orderBy(desc(count(specialVotes.id)));

    return result.map(row => ({
      ...row.business,
      voteCount: row.voteCount
    }));
  }

  async getSponsors(): Promise<Sponsor[]> {
    return await db.select().from(sponsors)
      .where(eq(sponsors.active, true))
      .orderBy(sponsors.tier);
  }

  async getSponsorsByTier(tier: string): Promise<Sponsor[]> {
    return await db.select().from(sponsors)
      .where(and(eq(sponsors.tier, tier as any), eq(sponsors.active, true)));
  }

  async getCategorySponsor(category: string): Promise<Sponsor | undefined> {
    const [sponsor] = await db.select().from(sponsors)
      .where(and(eq(sponsors.categorySponsorship, category as any), eq(sponsors.active, true)));
    return sponsor || undefined;
  }

  async getCampaignSettings(): Promise<CampaignSettings | undefined> {
    const [settings] = await db.select().from(campaignSettings)
      .orderBy(desc(campaignSettings.updatedAt))
      .limit(1);
    return settings || undefined;
  }

  async updateCampaignStats(): Promise<void> {
    const [nomCount] = await db.select({ count: count() }).from(nominations);
    const [voteCount] = await db.select({ count: count() }).from(votes);
    const [businessCount] = await db.select({ count: count() }).from(businesses);

    await db.update(campaignSettings)
      .set({
        totalNominations: nomCount.count,
        totalVotes: voteCount.count,
        totalBusinesses: businessCount.count,
        updatedAt: new Date()
      });
  }

  async trackSponsorEngagement(event: InsertSponsorEngagementEvent): Promise<SponsorEngagementEvent> {
    const [engagementEvent] = await db.insert(sponsorEngagementEvents)
      .values(event)
      .returning();
    
    // Update daily analytics
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const [existingAnalytics] = await db.select()
      .from(sponsorAnalytics)
      .where(and(
        eq(sponsorAnalytics.sponsorId, event.sponsorId),
        eq(sponsorAnalytics.date, today)
      ));

    const updateData: any = {
      totalEngagement: sql`${sponsorAnalytics.totalEngagement} + 1`
    };

    if (event.eventType === 'logo_view') {
      updateData.logoViews = sql`${sponsorAnalytics.logoViews} + 1`;
    } else if (event.eventType === 'website_click') {
      updateData.websiteClicks = sql`${sponsorAnalytics.websiteClicks} + 1`;
    } else if (event.eventType === 'category_view') {
      updateData.categoryPageViews = sql`${sponsorAnalytics.categoryPageViews} + 1`;
    }

    if (existingAnalytics) {
      await db.update(sponsorAnalytics)
        .set(updateData)
        .where(eq(sponsorAnalytics.id, existingAnalytics.id));
    } else {
      await db.insert(sponsorAnalytics)
        .values({
          sponsorId: event.sponsorId,
          date: today,
          websiteClicks: event.eventType === 'website_click' ? 1 : 0,
          logoViews: event.eventType === 'logo_view' ? 1 : 0,
          categoryPageViews: event.eventType === 'category_view' ? 1 : 0,
          totalEngagement: 1
        });
    }

    return engagementEvent;
  }

  async getSponsorAnalytics(sponsorId: string, startDate?: Date, endDate?: Date): Promise<SponsorAnalytics[]> {
    let conditions = [eq(sponsorAnalytics.sponsorId, sponsorId)];

    if (startDate) {
      conditions.push(sql`${sponsorAnalytics.date} >= ${startDate}`);
    }
    if (endDate) {
      conditions.push(sql`${sponsorAnalytics.date} <= ${endDate}`);
    }

    return await db.select().from(sponsorAnalytics)
      .where(and(...conditions))
      .orderBy(desc(sponsorAnalytics.date));
  }

  async getSponsorEngagementSummary(sponsorId: string, days: number = 30): Promise<{
    totalViews: number;
    totalClicks: number;
    categoryViews: number;
    dailyBreakdown: Array<{
      date: string;
      views: number;
      clicks: number;
      engagement: number;
    }>;
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const analytics = await this.getSponsorAnalytics(sponsorId, startDate);
    
    const totalViews = analytics.reduce((sum, a) => sum + (a.logoViews || 0), 0);
    const totalClicks = analytics.reduce((sum, a) => sum + (a.websiteClicks || 0), 0);
    const categoryViews = analytics.reduce((sum, a) => sum + (a.categoryPageViews || 0), 0);

    const dailyBreakdown = analytics.map(a => ({
      date: a.date.toISOString().split('T')[0],
      views: a.logoViews || 0,
      clicks: a.websiteClicks || 0,
      engagement: a.totalEngagement || 0
    }));

    return {
      totalViews,
      totalClicks,
      categoryViews,
      dailyBreakdown
    };
  }

  async getAllSponsorsAnalytics(days: number = 30): Promise<Array<{
    sponsor: Sponsor;
    totalViews: number;
    totalClicks: number;
    categoryViews: number;
    engagementRate: number;
  }>> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const sponsorsWithAnalytics = await db.select({
      sponsor: sponsors,
      analytics: sponsorAnalytics
    })
    .from(sponsors)
    .leftJoin(sponsorAnalytics, and(
      eq(sponsors.id, sponsorAnalytics.sponsorId),
      sql`${sponsorAnalytics.date} >= ${startDate}`
    ))
    .where(eq(sponsors.active, true));

    const groupedData = new Map();
    
    sponsorsWithAnalytics.forEach(row => {
      const sponsorId = row.sponsor.id;
      if (!groupedData.has(sponsorId)) {
        groupedData.set(sponsorId, {
          sponsor: row.sponsor,
          totalViews: 0,
          totalClicks: 0,
          categoryViews: 0,
          totalEngagement: 0
        });
      }
      
      if (row.analytics) {
        const data = groupedData.get(sponsorId);
        data.totalViews += row.analytics.logoViews || 0;
        data.totalClicks += row.analytics.websiteClicks || 0;
        data.categoryViews += row.analytics.categoryPageViews || 0;
        data.totalEngagement += row.analytics.totalEngagement || 0;
      }
    });

    return Array.from(groupedData.values()).map(data => ({
      ...data,
      engagementRate: data.totalViews > 0 ? (data.totalClicks / data.totalViews) * 100 : 0
    }));
  }
}

export const storage = new DatabaseStorage();
