import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "@shared/storage";
import { sponsorAnalyticsService } from "./sponsor-analytics-service";
import { insertUserSchema, insertBusinessSchema, insertNominationSchema, insertVoteSchema, insertSpecialNominationSchema, insertSpecialVoteSchema, insertSponsorEngagementEventSchema } from "@shared/schema";
import { z } from "zod";

export async function registerRoutes(app: Express): Promise<Server> {
  // User routes
  app.post("/api/users", async (req, res) => {
    try {
      const userData = insertUserSchema.parse(req.body);
      
      // Check if user already exists
      const existingUser = await storage.getUserByEmail(userData.email);
      if (existingUser) {
        return res.json(existingUser);
      }

      const user = await storage.createUser(userData);
      res.json(user);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/users/:email", async (req, res) => {
    try {
      const user = await storage.getUserByEmail(req.params.email);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(user);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Business routes
  app.get("/api/businesses", async (req, res) => {
    try {
      const { category } = req.query;
      let businesses;
      
      if (category) {
        businesses = await storage.getBusinessesByCategory(category as string);
      } else {
        businesses = await storage.getAllBusinesses();
      }
      
      res.json(businesses);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/businesses/:id", async (req, res) => {
    try {
      const business = await storage.getBusiness(req.params.id);
      if (!business) {
        return res.status(404).json({ message: "Business not found" });
      }
      res.json(business);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/businesses/claim", async (req, res) => {
    try {
      const { businessId, claimCode } = req.body;
      const business = await storage.claimBusiness(businessId, claimCode);
      if (!business) {
        return res.status(404).json({ message: "Invalid business ID or claim code" });
      }
      res.json(business);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Nomination routes
  app.post("/api/nominations", async (req, res) => {
    try {
      const nominationData = insertNominationSchema.parse(req.body);
      
      // Check if business already exists
      let business = await storage.getBusinessByNameAndCategory(
        req.body.businessName, 
        nominationData.businessId
      );

      if (!business) {
        // Create new business
        const businessData = insertBusinessSchema.parse({
          name: req.body.businessName,
          category: req.body.category,
          neighborhood: req.body.neighborhood,
          contactInfo: req.body.contactInfo,
          description: nominationData.reason
        });
        business = await storage.createBusiness(businessData);
      }

      // Create nomination
      const nomination = await storage.createNomination({
        businessId: business.id,
        userId: nominationData.userId,
        reason: nominationData.reason
      });

      // Update campaign stats
      await storage.updateCampaignStats();

      res.json({ nomination, business });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/nominations/recent", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const nominations = await storage.getRecentNominations(limit);
      res.json(nominations);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nominations/:id/approve", async (req, res) => {
    try {
      await storage.approveNomination(req.params.id);
      res.json({ message: "Nomination approved" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Vote routes
  app.post("/api/votes", async (req, res) => {
    try {
      const voteData = insertVoteSchema.parse(req.body);
      
      // Check if user has already voted in this category today
      const hasVoted = await storage.hasUserVotedInCategory(
        voteData.userId, 
        voteData.category, 
        new Date()
      );

      if (hasVoted) {
        return res.status(400).json({ message: "You have already voted in this category today" });
      }

      const vote = await storage.createVote({
        ...voteData,
        ipAddress: req.ip || req.connection.remoteAddress
      });

      // Update campaign stats
      await storage.updateCampaignStats();

      res.json(vote);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/leaderboard/:category", async (req, res) => {
    try {
      const leaderboard = await storage.getLeaderboardByCategory(req.params.category);
      res.json(leaderboard);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/businesses/:id/vote-count", async (req, res) => {
    try {
      const count = await storage.getVoteCountByBusiness(req.params.id);
      res.json({ count });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Special nominations and votes
  app.post("/api/special-nominations", async (req, res) => {
    try {
      const nominationData = insertSpecialNominationSchema.parse(req.body);
      const nomination = await storage.createSpecialNomination(nominationData);
      res.json(nomination);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.post("/api/special-votes", async (req, res) => {
    try {
      const voteData = insertSpecialVoteSchema.parse(req.body);
      
      // Check if user has already voted in this special award today
      const hasVoted = await storage.hasUserVotedInSpecialAward(
        voteData.userId, 
        voteData.awardType, 
        new Date()
      );

      if (hasVoted) {
        return res.status(400).json({ message: "You have already voted for this special award today" });
      }

      const vote = await storage.createSpecialVote({
        ...voteData,
        ipAddress: req.ip || req.connection.remoteAddress
      });

      res.json(vote);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/special-leaderboard/:awardType", async (req, res) => {
    try {
      const leaderboard = await storage.getSpecialAwardLeaderboard(req.params.awardType);
      res.json(leaderboard);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Sponsor routes
  app.get("/api/sponsors", async (req, res) => {
    try {
      const { tier } = req.query;
      let sponsors;
      
      if (tier) {
        sponsors = await storage.getSponsorsByTier(tier as string);
      } else {
        sponsors = await storage.getSponsors();
      }
      
      res.json(sponsors);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Partner endpoints (aliases for sponsor endpoints)
  app.get("/api/partners", async (req, res) => {
    try {
      const { tier } = req.query;
      let sponsors;
      
      if (tier) {
        sponsors = await storage.getSponsorsByTier(tier as string);
      } else {
        sponsors = await storage.getSponsors();
      }
      
      res.json(sponsors);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/sponsors/category/:category", async (req, res) => {
    try {
      const sponsor = await storage.getCategorySponsor(req.params.category);
      res.json(sponsor);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Campaign settings
  app.get("/api/campaign-settings", async (req, res) => {
    try {
      const settings = await storage.getCampaignSettings();
      res.json(settings);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Partner analytics routes (aliases for sponsor analytics)
  app.post("/api/partners/track-engagement", async (req, res) => {
    try {
      const eventData = {
        sponsorId: req.body.sponsorId,
        eventType: req.body.eventType,
        userId: req.body.userId,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        referrer: req.body.referrer
      };
      
      const event = await sponsorAnalyticsService.trackSponsorEngagement(eventData);
      res.json(event);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/partners/analytics", async (req, res) => {
    try {
      const { days } = req.query;
      const analytics = await sponsorAnalyticsService.getAllSponsorsAnalytics(days ? parseInt(days as string) : undefined);
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/partners/engagement-summary/:sponsorId", async (req, res) => {
    try {
      const { days } = req.query;
      const summary = await sponsorAnalyticsService.getSponsorEngagementSummary(
        req.params.sponsorId, 
        days ? parseInt(days as string) : undefined
      );
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/partners/:sponsorId/analytics", async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      const analytics = await storage.getSponsorAnalytics(
        req.params.sponsorId,
        startDate ? new Date(startDate as string) : undefined,
        endDate ? new Date(endDate as string) : undefined
      );
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Sponsor analytics routes
  app.post("/api/sponsors/track-engagement", async (req, res) => {
    try {
      const eventData = {
        sponsorId: req.body.sponsorId,
        eventType: req.body.eventType,
        userId: req.body.userId,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        referrer: req.body.referrer
      };
      
      const event = await sponsorAnalyticsService.trackSponsorEngagement(eventData);
      res.json(event);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get("/api/sponsors/analytics", async (req, res) => {
    try {
      const { days } = req.query;
      const analytics = await sponsorAnalyticsService.getAllSponsorsAnalytics(days ? parseInt(days as string) : undefined);
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/sponsors/engagement-summary/:sponsorId", async (req, res) => {
    try {
      const { days } = req.query;
      const summary = await sponsorAnalyticsService.getSponsorEngagementSummary(
        req.params.sponsorId, 
        days ? parseInt(days as string) : undefined
      );
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/sponsors/:sponsorId/analytics", async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      const analytics = await storage.getSponsorAnalytics(
        req.params.sponsorId,
        startDate ? new Date(startDate as string) : undefined,
        endDate ? new Date(endDate as string) : undefined
      );
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
