package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.service.StudentService;

import java.util.List;

/** The Students and Waiting for approval tabs. Read-only contact details (A4). */
public final class StudentDtos {

    private StudentDtos() {
    }

    public record StudentDto(String studentId, String familyId, String status, String studentName, boolean isMinor,
                             String relationship, String clientName, String clientEmail, String clientPhone,
                             String skatingOrg, String registrationNumber, String signedUpAt) {
        public static StudentDto of(StudentRecord student) {
            return new StudentDto(student.studentId(), student.clientId(), student.status().name(), student.studentName(),
                    student.isMinor(), student.relationship().name(), student.clientName(), student.clientEmail(),
                    student.clientPhone(), student.skatingOrg().name(), student.registrationNumber(),
                    student.signedUpAt().toString());
        }
    }

    public record StudentsResponse(List<StudentDto> active, List<StudentDto> pending) {
        public static StudentsResponse of(StudentService.Lists lists) {
            return new StudentsResponse(lists.active().stream().map(StudentDto::of).toList(),
                    lists.pending().stream().map(StudentDto::of).toList());
        }
    }

    public record ApproveRequest(List<String> studentIds) {
    }
}
