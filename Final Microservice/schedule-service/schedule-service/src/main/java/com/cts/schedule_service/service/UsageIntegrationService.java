package com.cts.schedule_service.service;

import com.cts.schedule_service.Feign.usage.UsageBreakdownDTO;
import com.cts.schedule_service.Feign.usage.UsageBreakdownDTO;
import com.cts.schedule_service.Feign.usage.UsageDetailsDTO;
import com.cts.schedule_service.Feign.usage.UsageFeignClient;
import com.cts.schedule_service.Feign.usage.UsageSummaryDTO;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.List;

@Service
public class UsageIntegrationService {

        private final UsageFeignClient client;

        public UsageIntegrationService(UsageFeignClient client) {
            this.client = client;
        }

        public UsageSummaryDTO fetchSummary(LocalDate start, LocalDate end) {
            return client.getSummary(start, end);
        }

        public List<UsageDetailsDTO> fetchDetails(LocalDate start, LocalDate end) {
            return client.getDetails(start, end);
        }

        public List<UsageBreakdownDTO> fetchBreakdown(
                LocalDate start,
                LocalDate end,
                String groupBy
        ) {
            return client.getBreakdown(start, end, groupBy);
        }
    }

