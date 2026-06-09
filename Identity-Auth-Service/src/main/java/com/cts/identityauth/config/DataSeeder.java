package com.cts.identityauth.config;

import com.cts.identityauth.entity.Role;
import com.cts.identityauth.repository.RoleRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

@Configuration
public class DataSeeder {

    @Bean
    CommandLineRunner seedRoles(RoleRepository roleRepo) {
        return args -> {
            List<String> roles = List.of(
                "ADMIN",
                "CONTENT_OWNER",
                "RIGHTS_MANAGER",
                "SCHEDULER",
                "DISTRIBUTION_OPERATOR",
                "LEGAL_OFFICER",
                "PARTNER_ADMIN",
                "COMPLIANCE_OFFICER"
            );
            for (String name : roles) {
                if (roleRepo.findByName(name).isEmpty()) {
                    roleRepo.save(new Role(null, name));
                }
            }
        };
    }
}